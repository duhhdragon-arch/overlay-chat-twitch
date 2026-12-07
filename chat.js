// Overlay de chat da Twitch para o OBS (duhdragoon)
// Lê o chat como visitante anônimo: não usa conta, senha nem token.
//
// Parâmetros na URL:
//   ?canal=duhdragoon   canal a ler (padrão: CANAL_PADRAO abaixo)
//   &max=10             mensagens na tela ao mesmo tempo
//   &tempo=60           segundos até a mensagem sumir (0 = nunca)
//   &ocultar=nightbot,streamelements   usuários que não aparecem (bots)
//   &teste=1            não conecta; mostra mensagens de exemplo (inclusive ataques)
//
// Regra de segurança deste arquivo: NADA que vem do chat vira HTML.
// Todo texto entra com textContent / createTextNode, que o navegador trata como texto puro.
'use strict';

(() => {
  const params = new URLSearchParams(location.search);
  const CANAL_PADRAO = 'duhdragoon';  // usado quando a URL não diz o canal (ex.: arquivo local no OBS)
  const canal = (params.get('canal') || CANAL_PADRAO).toLowerCase().trim();
  const MAX = limitar(parseInt(params.get('max'), 10), 1, 30, 10);
  const TEMPO = limitar(parseInt(params.get('tempo'), 10), 0, 3600, 60);
  const OCULTAR = new Set((params.get('ocultar') || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean));
  const TESTE = params.get('teste') === '1';
  const MAX_CARACTERES = 400;

  const lista = document.getElementById('chat');
  const status = document.getElementById('status');

  function limitar(n, min, max, padrao) {
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : padrao;
  }

  function mostrarStatus(texto) {
    status.textContent = texto;
    status.hidden = !texto;
  }

  // ---------- Leitura do protocolo IRC da Twitch ----------

  // Valores das tags vêm "escapados" pelo padrão IRCv3.
  function desescaparTag(v) {
    return v.replace(/\\(.)/g, (_, c) => ({ s: ' ', ':': ';', '\\': '\\', r: '\r', n: '\n' }[c] ?? c));
  }

  // "@tags :prefixo COMANDO parametros :texto" -> objeto
  function lerLinha(linha) {
    const m = { tags: {}, prefixo: '', comando: '', params: [], texto: '' };
    let resto = linha;
    if (resto.startsWith('@')) {
      const fim = resto.indexOf(' ');
      for (const par of resto.slice(1, fim).split(';')) {
        const i = par.indexOf('=');
        const chave = i < 0 ? par : par.slice(0, i);
        m.tags[chave] = i < 0 ? '' : desescaparTag(par.slice(i + 1));
      }
      resto = resto.slice(fim + 1);
    }
    if (resto.startsWith(':')) {
      const fim = resto.indexOf(' ');
      m.prefixo = resto.slice(1, fim);
      resto = resto.slice(fim + 1);
    }
    const iTexto = resto.indexOf(' :');
    if (iTexto >= 0) {
      m.texto = resto.slice(iTexto + 2);
      resto = resto.slice(0, iTexto);
    }
    const partes = resto.split(' ').filter(Boolean);
    m.comando = partes.shift() || '';
    m.params = partes;
    return m;
  }

  // ---------- Validação do que vem de fora ----------

  const PALETA = ['#ff4545', '#ff9f43', '#feca57', '#1dd1a1', '#48dbfb', '#54a0ff', '#c56cf0', '#ff6b9d'];

  // Cor só passa se for exatamente #RRGGBB. Qualquer outra coisa é ignorada.
  function corSegura(cor, nome) {
    if (/^#[0-9a-fA-F]{6}$/.test(cor || '')) return clarear(cor);
    let h = 0;
    for (const c of nome) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return PALETA[h % PALETA.length];
  }

  // Nome com cor muito escura some no fundo escuro: clareia.
  function clarear(hex) {
    let [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    const luz = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    if (luz < 0.45) [r, g, b] = [r, g, b].map(v => Math.round(v + (255 - v) * 0.5));
    return `rgb(${r}, ${g}, ${b})`;
  }

  // Emotes: "25:0-4,12-16/1902:6-10". O ID entra numa URL, então só letras, números e _.
  function lerEmotes(tag) {
    const faixas = [];
    if (!tag) return faixas;
    for (const parte of tag.split('/')) {
      const [id, posicoes] = parte.split(':');
      // IDs reais da Twitch: só números (ex.: 25) ou emotesv2_ + 32 hexadecimais.
      if (!/^(?:\d{1,12}|emotesv2_[0-9a-f]{32})$/.test(id || '') || !posicoes) continue;
      for (const p of posicoes.split(',')) {
        const [ini, fim] = p.split('-').map(Number);
        if (Number.isInteger(ini) && Number.isInteger(fim) && ini <= fim) faixas.push({ id, ini, fim });
      }
    }
    return faixas.sort((a, b) => a.ini - b.ini);
  }

  // ---------- Montagem da mensagem (só createElement / textContent) ----------

  const LINK = /\b(?:https?:\/\/|www\.)\S+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|gg|tv|io|me|br|xyz|ly|co|app|link|shop|site|ru)(?:\/\S*)?/gi;

  function adicionarTexto(pai, texto) {
    let ultimo = 0;
    for (const m of texto.matchAll(LINK)) {
      if (m.index > ultimo) pai.append(document.createTextNode(texto.slice(ultimo, m.index)));
      const s = document.createElement('span');
      s.className = 'link';
      s.textContent = '[link]';
      pai.append(s);
      ultimo = m.index + m[0].length;
    }
    if (ultimo < texto.length) pai.append(document.createTextNode(texto.slice(ultimo)));
  }

  function montarTexto(texto, emotes) {
    const span = document.createElement('span');
    span.className = 'texto';
    // As posições dos emotes contam caracteres Unicode, não unidades UTF-16.
    const chars = Array.from(texto);
    let i = 0;
    for (const e of emotes) {
      if (e.ini < i || e.fim >= chars.length) continue;
      if (e.ini > i) adicionarTexto(span, chars.slice(i, e.ini).join(''));
      const img = document.createElement('img');
      img.className = 'emote';
      img.alt = chars.slice(e.ini, e.fim + 1).join('');
      // se a imagem não carregar, mostra o nome do emote como texto
      img.addEventListener('error', () => img.replaceWith(document.createTextNode(img.alt)), { once: true });
      img.src = `https://static-cdn.jtvnw.net/emoticons/v2/${e.id}/default/dark/1.0`;
      span.append(img);
      i = e.fim + 1;
    }
    if (i < chars.length) adicionarTexto(span, chars.slice(i).join(''));
    return span;
  }

  function selos(tagBadges) {
    const lista = [];
    const b = tagBadges || '';
    if (/(^|,)broadcaster\//.test(b)) lista.push(['', 'LIVE']);
    if (/(^|,)moderator\//.test(b)) lista.push(['mod', 'MOD']);
    if (/(^|,)vip\//.test(b)) lista.push(['vip', 'VIP']);
    return lista.map(([classe, texto]) => {
      const s = document.createElement('span');
      s.className = 'selo' + (classe ? ' ' + classe : '');
      s.textContent = texto;
      return s;
    });
  }

  function mostrarMensagem(m) {
    const login = (m.prefixo.split('!')[0] || '').toLowerCase();
    if (OCULTAR.has(login)) return;

    let texto = m.texto;
    let acao = false;
    const ACTION = /^\u0001ACTION (.*)\u0001$/s.exec(texto);
    if (ACTION) { texto = ACTION[1]; acao = true; }
    let emotes = lerEmotes(m.tags.emotes);
    if (Array.from(texto).length > MAX_CARACTERES) {
      texto = Array.from(texto).slice(0, MAX_CARACTERES).join('') + '…';
      emotes = emotes.filter(e => e.fim < MAX_CARACTERES);
    }

    const nomeExibido = m.tags['display-name'] || login;
    const li = document.createElement('li');
    li.className = 'msg' + (acao ? ' acao' : '');
    li.dataset.id = m.tags.id || '';
    li.dataset.usuario = m.tags['user-id'] || '';

    const nome = document.createElement('span');
    nome.className = 'nome';
    nome.textContent = nomeExibido;
    nome.style.color = corSegura(m.tags.color, login);

    li.append(...selos(m.tags.badges), nome, montarTexto(texto, emotes));
    lista.append(li);

    while (lista.children.length > MAX) lista.firstElementChild.remove();
    if (TEMPO > 0) setTimeout(() => sumir(li), TEMPO * 1000);
  }

  function sumir(li) {
    if (!li.isConnected) return;
    li.classList.add('some');
    li.addEventListener('animationend', () => li.remove(), { once: true });
  }

  // Moderação: se um mod apaga a mensagem ou bane alguém, some do overlay também.
  function moderacao(m) {
    if (m.comando === 'CLEARMSG') {
      const alvo = m.tags['target-msg-id'];
      for (const li of lista.children) if (alvo && li.dataset.id === alvo) li.remove();
    } else if (m.comando === 'CLEARCHAT') {
      const alvo = m.tags['target-user-id'];
      if (!alvo) { lista.replaceChildren(); return; }
      for (const li of [...lista.children]) if (li.dataset.usuario === alvo) li.remove();
    }
  }

  function tratar(linha) {
    const m = lerLinha(linha);
    switch (m.comando) {
      case 'PRIVMSG': mostrarMensagem(m); break;
      case 'CLEARMSG':
      case 'CLEARCHAT': moderacao(m); break;
    }
    return m;
  }

  // ---------- Conexão ----------

  let espera = 1000;
  function conectar() {
    mostrarStatus('conectando ao chat…');
    const ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443');
    ws.onopen = () => {
      ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      ws.send('PASS SCHMOOPIIE');                                   // senha fictícia aceita para visitantes
      ws.send('NICK justinfan' + Math.floor(10000 + Math.random() * 89999)); // visitante anônimo
      ws.send('JOIN #' + canal);
    };
    ws.onmessage = ev => {
      for (const linha of String(ev.data).split('\r\n')) {
        if (!linha) continue;
        if (linha.startsWith('PING')) { ws.send('PONG' + linha.slice(4)); continue; }
        const m = tratar(linha);
        if (m.comando === '366') { mostrarStatus(''); espera = 1000; }  // entrou no canal
        if (m.comando === 'RECONNECT') ws.close();
      }
    };
    ws.onclose = () => {
      mostrarStatus('chat desconectado, tentando de novo…');
      setTimeout(conectar, espera);
      espera = Math.min(espera * 2, 30000);  // espera cada vez maior, até 30 s
    };
  }

  // ---------- Modo de teste ----------

  function testar() {
    const ex = [
      '@badges=broadcaster/1;color=#C8102E;display-name=duhdragoon;emotes=;id=a1;user-id=1 :duhdragoon!duhdragoon@x PRIVMSG #t :Bem-vindos à live! 🐉',
      '@badges=moderator/1;color=#1E90FF;display-name=ModAmigo;emotes=25:5-9;id=a2;user-id=2 :modamigo!modamigo@x PRIVMSG #t :boa! Kappa bora jogar',
      '@badges=;color=;display-name=Visitante;emotes=;id=a3;user-id=3 :visitante!visitante@x PRIVMSG #t :<img src=x onerror="document.body.dataset.hackeado=1">',
      '@badges=;color=red;onerror=x;display-name=<b>Hacker</b>;emotes=;id=a4;user-id=4 :hacker!hacker@x PRIVMSG #t :<script>document.body.dataset.hackeado=1</script>',
      '@badges=;color=#000011;display-name=Golpista;emotes=../../evil:0-3/emotesv2_x/1:0-3;id=a5;user-id=5 :golpista!golpista@x PRIVMSG #t :ganhe inscrição grátis em www.golpe-twitch.ru/premio e bit.ly/abc',
      '@badges=vip/1;color=#A1199C;display-name=AmigoVIP;emotes=;id=a6;user-id=6 :amigovip!amigovip@x PRIVMSG #t :\u0001ACTION mandou um abraço\u0001',
      '@badges=;color=#00FF7F;display-name=Spammer;emotes=;id=a7;user-id=7 :spammer!spammer@x PRIVMSG #t :mensagem que o mod vai apagar',
      '@target-msg-id=a7 :tmi.twitch.tv CLEARMSG #t :mensagem que o mod vai apagar',
    ];
    ex.forEach(tratar);
    // Verificação automática: nenhum HTML do chat pode ter virado elemento de verdade.
    const imgsEstranhas = lista.querySelectorAll('img:not(.emote)').length;
    const scripts = lista.querySelectorAll('script, b').length;
    const emotesRuins = [...lista.querySelectorAll('img.emote')].filter(i => !/^https:\/\/static-cdn\.jtvnw\.net\/emoticons\/v2\/(?:\d+|emotesv2_[0-9a-f]{32})\//.test(i.src)).length;
    const apagada = [...lista.children].some(li => li.dataset.id === 'a7');
    const ok = !imgsEstranhas && !scripts && !emotesRuins && !apagada && !document.body.dataset.hackeado;
    document.body.dataset.verificacao = ok ? 'OK' : `FALHOU imgs=${imgsEstranhas} scripts=${scripts} emotes=${emotesRuins} apagada=${apagada}`;
  }

  // ---------- Início ----------

  if (TESTE) {
    testar();
  } else if (!/^[a-z0-9_]{3,25}$/.test(canal)) {
    mostrarStatus('Informe o canal na URL: chat.html?canal=seu_canal');
  } else {
    conectar();
  }
})();
