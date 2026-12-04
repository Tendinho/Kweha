# Kweha

Jogo de palavras inspirado no STOP, com modo contra o computador e multiplayer online.
O projeto é uma aplicação web servida por um pequeno servidor Node.js e funciona com
ou sem o servidor. A única dependência de runtime é `ws`, usada pelo relay WebSocket do
multiplayer; o modo offline não precisa dela.

## Requisitos

- Node.js **24 ou superior** (o servidor usa `node:sqlite`). A versão está definida em `.nvmrc`.
- npm (incluído com o Node.js).
- Um navegador moderno (Chrome, Edge, Firefox ou Safari).

## Arranque rápido

```bash
npm install
cp .env.example .env        # Windows: copy .env.example .env
npm start
```

Abre <http://localhost:8000>.

O ficheiro `.env` é opcional para jogar localmente: sem ele o servidor usa
`127.0.0.1:8000` e cria a base de dados em `data/stop.db`.

Para desenvolvimento com reinício automático:

```bash
npm run dev
```

## Jogar com amigos agora (link temporário)

No Windows, faz duplo clique em `publicar.bat`. O script:

1. descarrega o `cloudflared` na primeira utilização;
2. arranca o servidor Kweha (ou reutiliza um que já esteja a correr);
3. cria um link HTTPS público `https://....trycloudflare.com`;
4. abre o link no navegador.

O `publicar.ps1` respeita `PORT` e `HOST` definidos no `.env`. Se fechares a janela,
apenas o túnel termina; um servidor que já estivesse a correr continua ativo.

Partilha esse link com os outros jogadores e mantém a janela aberta. O endereço muda
cada vez que executas o script e só funciona enquanto o teu PC e a janela estiverem
ligados. Para terminar, fecha a janela ou executa `parar-publicar.bat`.

Este modo usa o Cloudflare Quick Tunnel, é gratuito e não precisa de conta. Para um
endereço fixo e sempre online, usa a VPS descrita em [DEPLOY.md](DEPLOY.md).

## Instalar como aplicação

O Kweha é uma PWA: depois de aberto no navegador, podes instalá-lo para ficar com um
atalho próprio (sem escrever o endereço de cada vez).

- No menu principal (ou no ecrã de login) carrega em **Instalar app**.
- No Chrome/Edge no computador, também podes usar o ícone de instalação na barra de
  endereço ou o menu **⋮ > Instalar aplicação**.
- No Android, usa o menu **⋮ > Instalar aplicação**.
- No iPhone/iPad (Safari), toca em **Partilhar > Adicionar ao ecrã principal**.

A aplicação instalada abre numa janela própria e o service worker guarda os ecrãs
principais para funcionar mesmo sem Internet. O modo multiplayer continua a precisar
de ligação à rede.

## Modos de jogo

### Offline / Com PC

Não precisa de servidor nem de Internet. Podes abrir diretamente o `index.html` no
navegador, ou usar o servidor para teres também login e estatísticas.

- Modo `Com PC`: jogas sozinho contra o computador.
- Antes de começar escolhes as categorias, o número de rondas (3, 5, 10 ou 15) e o
  tempo por ronda (60, 90, 120 ou 180 segundos).
- Se fechares a página a meio de uma partida, o jogo oferece retomá-la na próxima vez.
- Contas, login local e estatísticas precisam do servidor Node.js.

### Online / Multiplayer

- Até 10 jogadores por sala.
- O anfitrião escolhe as categorias e o número de rondas para toda a sala.
- O anfitrião cria a sala e partilha o código de 5 caracteres.
- Os restantes jogadores escolhem `Entrar na sala` e introduzem o código. Quem entra
  depois do início fica em modo espectador (sem poder responder).
- O anfitrião pode expulsar jogadores no lobby.
- No lobby, o anfitrião pode escolher `Casual`, `Liga` ou `Eliminatória`.
  - `Liga`: todos se enfrentam 1vs1; cada vitória vale 3 pontos. Empates com três ou
    mais jogadores são desempatados com um mini-torneio entre todos.
  - `Eliminatória`: bracket até 10 jogadores, com desempates e avanço por desistência.
    A lista de eliminados aparece no resumo de cada ronda.
- O multiplayer usa um relay WebSocket no próprio servidor (`/ws/relay`) e, quando
  disponível, a biblioteca PeerJS local (`assets/vendor/peerjs.min.js`) como alternativa.
- O modo online precisa de Internet. Redes muito restritivas (empresas/escolas) podem
  bloquear WebSockets ou WebRTC.

## Configuração

Copia `.env.example` para `.env` e ajusta os valores necessários.

| Variável | Descrição | Omissão |
| --- | --- | --- |
| `HOST` | Interface onde o servidor escuta. Usa `0.0.0.0` em contentores/hosting. | `127.0.0.1` |
| `PORT` | Porta HTTP. | `8000` |
| `COOKIE_SECURE` | `1` para cookies apenas em HTTPS (produção). | `0` |
| `DB_PATH` | Caminho da base de dados SQLite. | `data/stop.db` |
| `PUBLIC_URL` | URL público canónico, sem barra final (links de email/redirect). | detetado em Render |
| `GOOGLE_CLIENT_ID` | Client ID do Google OAuth. | vazio |
| `GOOGLE_CLIENT_SECRET` | Client Secret do Google OAuth. | vazio |
| `GOOGLE_REDIRECT_URI` | Redirect URI registado no Google. | calculado em localhost |
| `GOOGLE_TOKEN_URL` | Endpoint de troca de token do Google (raramente precisa de mudar). | endpoint oficial |
| `MAIL_WEBHOOK_URL` | Webhook HTTP que recebe emails transacionais (verificação/recuperação). | vazio (só faz log) |
| `MAIL_FROM` | Remetente usado nos emails. | valor interno |
| `AUTH_DEBUG_TOKENS` | `1` devolve os tokens de recuperação/verificação na resposta da API. **Só para desenvolvimento.** | `0` |

### Login com Google (opcional)

1. Cria credenciais OAuth 2.0 em <https://console.cloud.google.com/apis/credentials>.
2. Adiciona o redirect URI autorizado:
   - Local: `http://localhost:8000/api/auth/google/callback`
   - Produção: `https://o-teu-dominio/api/auth/google/callback`
3. Preenche `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` e `GOOGLE_REDIRECT_URI` no `.env`.
4. Reinicia o servidor.

Sem credenciais válidas, o botão do Google fica indisponível e o login local continua
a funcionar.

### Email e recuperação de conta

O login local inclui confirmação de email, recuperação de palavra-passe, alteração de
email/palavra-passe, término de todas as sessões e eliminação de conta. Sem
`MAIL_WEBHOOK_URL`, o servidor apenas escreve o email no log (útil em desenvolvimento).
Com `AUTH_DEBUG_TOKENS=1`, os tokens também aparecem na resposta da API para testes.

## Publicar num repositório / hosting

### Render (grátis, mais rápido para testar)

O ficheiro `render.yaml` já configura tudo (Node 24, `HOST=0.0.0.0`,
`COOKIE_SECURE=1`, health check em `/api/health`).

1. Faz push do repositório para o GitHub.
2. Em <https://dashboard.render.com> escolhe **New > Blueprint**, liga a conta GitHub
   e seleciona o repositório `Kweha`.
3. Confirma o serviço `kwehaao` e espera pelo primeiro deploy.
4. Abre o URL `https://kwehaao.onrender.com` (ou o URL indicado pelo Render) e partilha-o com os outros jogadores. Define `PUBLIC_URL` com esse URL para os links de email ficarem corretos.

Limitações do plano gratuito:

- a instância adormece após ~15 minutos sem tráfego; o primeiro acesso depois disso
  demora cerca de um minuto a acordar;
- o disco é temporário, por isso contas e estatísticas são apagadas em cada deploy ou
  reinício. Para dados permanentes, usa a VPS descrita em [DEPLOY.md](DEPLOY.md).

### Servidor Node.js (recomendado para tudo)

Funciona em Render, Railway, Fly.io, VPS, Docker, etc.

- Comando de arranque: `npm start`
- Define `HOST=0.0.0.0` e `PORT` fornecida pela plataforma.
- Usa um volume/disco persistente para `data/` (ou aponta `DB_PATH` para um caminho persistente).
- Em produção com HTTPS, define `COOKIE_SECURE=1`.
- Configura o redirect URI do Google com o domínio final.

Para a receita completa com **Oracle Cloud Always Free + DuckDNS + Caddy + HTTPS**,
segue [DEPLOY.md](DEPLOY.md).

Health check: `GET /api/health`.

### Hosting estático (GitHub Pages, Netlify, Vercel static)

O jogo em si (modo Com PC e multiplayer PeerJS) funciona, mas **não** há API de contas:

- Login local, Google, estatísticas e gravação de resultados não funcionam.
- O `index.html` da raiz redireciona para `html/index.html`, por isso funciona em subpastas.

Se precisares de contas e estatísticas, publica com o servidor Node.js.

## Segurança

- Nunca faças commit do `.env`; ele já está no `.gitignore`.
- O `data/stop.db` também é ignorado por conter contas e sessões reais.
- Se alguma credencial Google foi partilhada ou exposta, revoga-a e cria outra.
- As palavras-passe são guardadas com `scrypt` e as sessões usam cookies `HttpOnly`.

## Estrutura

```text
.
├── index.html            # entrada que redireciona para html/
├── html/                 # ecrãs do jogo
├── css/                  # estilos
├── js/                   # lógica do cliente
├── assets/               # imagens, sons, vídeo, ícones e PeerJS local
├── manifest.webmanifest  # identidade da aplicação instalável (PWA)
├── sw.js                 # service worker para instalação e modo offline
├── data/                 # base de dados SQLite (gerada em runtime)
├── deploy/               # systemd, Caddyfile e guia de VPS
├── server/server.js      # servidor HTTP, API de autenticação e ficheiros estáticos
├── publicar.bat          # link público temporário no Windows
├── parar-publicar.bat    # encerra o servidor e o túnel temporário
├── render.yaml           # deploy gratuito no Render (Blueprint)
├── .env.example          # exemplo de configuração
├── DEPLOY.md             # publicação no GitHub + Oracle Cloud + DuckDNS
└── package.json
```

## Problemas comuns

- **`node:sqlite` em falta**: estás a usar Node antigo. Instala Node 24 (`nvm use`).
- **Porta 8000 em uso**: fecha a aplicação que a está a usar ou muda `PORT` no `.env`.
- **Sala não encontrada**: confirma o código, a ligação à Internet e se o anfitrião
  ainda tem a sala aberta. Firewalls podem bloquear WebSockets ou WebRTC.
- **Redirecionamento do Google inválido**: o `GOOGLE_REDIRECT_URI` tem de ser
  exatamente igual ao registado no Google Cloud Console.
