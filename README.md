# Overlay de chat da Twitch para o OBS, feito com segurança em mente

Overlay leve que mostra o chat da Twitch na live, como **fonte de navegador do OBS**.
HTML, CSS e JavaScript puros, sem framework e sem dependências.

Mostrar o chat na tela parece simples, mas tem um detalhe perigoso: **qualquer pessoa da internet escreve texto que vai ser renderizado dentro de um navegador** (o OBS usa o Chromium). Este projeto trata cada mensagem como entrada não confiável.

![Autoteste com mensagens maliciosas renderizadas como texto inofensivo](docs/autoteste.png)

*Autoteste: as tentativas de XSS aparecem como texto, o link de golpe vira `[link]` e a mensagem apagada pelo moderador some.*

## Modelo de ameaças

| Ameaça | Exemplo | Defesa |
|---|---|---|
| **XSS armazenado no chat** | `<img src=x onerror=...>` enviado como mensagem | Todo texto entra com `textContent` / `createTextNode`. Nenhum `innerHTML` com dado externo. |
| **HTML no nome de exibição** | `display-name=<b>Hacker</b>` | Mesmo tratamento: nome é só texto. |
| **Injeção de CSS pela cor** | tag `color` com valor fora do padrão | Cor só é aceita se casar com `^#[0-9a-fA-F]{6}$`; senão usa uma paleta fixa. |
| **Injeção na URL do emote** | ID de emote `../../evil` | ID só é aceito no formato real da Twitch (`^\d+$` ou `emotesv2_` + 32 hex). |
| **Divulgação de golpe na live** | `ganhe inscrição grátis em bit.ly/...` | Links e domínios são trocados por `[link]`. O overlay nunca mostra links clicáveis nem legíveis. |
| **Conteúdo removido por moderação continuar na tela** | mod apaga mensagem ou bane usuário | Trata `CLEARMSG` e `CLEARCHAT`: a mensagem (ou todas do usuário) sai do overlay também. |
| **Se algo escapar mesmo assim** | qualquer falha nas defesas acima | **Content Security Policy**: só roda `chat.js` local, só conecta em `wss://irc-ws.chat.twitch.tv`, só carrega imagens de `static-cdn.jtvnw.net`. Script inline ou de fora é bloqueado pelo navegador. |
| **Vazamento de credencial** | token da conta exposto num arquivo do overlay | Não existe credencial: o chat é lido como visitante anônimo (`justinfanNNNNN`). Só leitura. |

Defesa em profundidade: a validação e o `textContent` são a primeira linha de defesa; a CSP é a segunda, para o caso de a primeira falhar.

## Como funciona

1. Abre um WebSocket com TLS para `wss://irc-ws.chat.twitch.tv`.
2. Pede as capacidades `twitch.tv/tags` e `twitch.tv/commands` (cor, emotes, selos, moderação).
3. Entra como visitante anônimo e faz `JOIN` no canal.
4. Lê cada linha IRCv3 (tags, prefixo, comando, texto), valida e monta o DOM elemento por elemento.
5. Responde `PING` com `PONG`, reconecta com espera exponencial (1 s, 2 s, 4 s... até 30 s) e obedece `RECONNECT`.

Pensado para PC modesto: no máximo N mensagens no DOM, sem framework, e no OBS a fonte roda a 15 fps e é desligada quando a cena sai do ar.

## Uso no OBS

1. Baixe a pasta (`chat.html`, `chat.css`, `chat.js`).
2. Em `chat.js`, troque `CANAL_PADRAO` pelo seu canal.
3. No OBS: **Fonte → Navegador → Arquivo local** → `chat.html`. Tamanho sugerido: 328 × 420.
4. Marque **"Desligar a fonte quando não estiver visível"** e, se quiser economizar CPU, FPS personalizado = 15.

Também dá para usar por URL, com parâmetros:

| Parâmetro | Padrão | O que faz |
|---|---|---|
| `canal` | `CANAL_PADRAO` | canal a ler |
| `max` | 10 | mensagens na tela |
| `tempo` | 60 | segundos até a mensagem sumir (0 = nunca) |
| `ocultar` | — | usuários escondidos, separados por vírgula (ex.: `nightbot,streamelements`) |
| `teste` | — | `1` = não conecta; roda o autoteste |

## Autoteste de segurança

Sirva a pasta localmente e abra com `?teste=1`:

```bash
python -m http.server 8765 --bind 127.0.0.1
# abra http://127.0.0.1:8765/chat.html?teste=1
```

O modo de teste injeta mensagens maliciosas (XSS por `onerror`, `<script>`, HTML no nome, emote com caminho falso, link de golpe e uma mensagem apagada por moderador) e grava o resultado em `<body data-verificacao="...">`: `OK` ou o motivo da falha. Dá para checar sem abrir janela:

```bash
chrome --headless=new --dump-dom "http://127.0.0.1:8765/chat.html?teste=1" | grep -o 'data-verificacao="[^"]*"'
```

## O que aprendi

- XSS não é só em formulário de site: qualquer lugar que renderiza texto de terceiros dentro de um navegador é superfície de ataque, inclusive o OBS.
- `textContent` resolve a maior parte; CSP é a rede de proteção para quando o código falha.
- Validar por **lista do que é permitido** (formato exato da cor, do ID) é mais seguro do que tentar bloquear o que é perigoso.
- Protocolos antigos ainda estão por aí: o chat da Twitch é IRC (1988) transportado em WebSocket.

## Referências

- [OWASP: Cross Site Scripting Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html)
- [MDN: Content Security Policy](https://developer.mozilla.org/pt-BR/docs/Web/HTTP/CSP)
- [Twitch: Chat e IRC](https://dev.twitch.tv/docs/chat/irc/)

## Licença

MIT
