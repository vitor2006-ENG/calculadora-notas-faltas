# Calculadora de notas e faltas

Descubra quanto você precisa tirar para passar e quantas aulas ainda pode faltar, matéria por matéria.

![Tela da calculadora com a nota necessária, a régua da média e o controle de faltas](docs/tela.png)

## O que faz

- Organiza provas, ADOs e projeto (PI), com quantas notas você quiser em cada tipo.
- Calcula a média por pesos ou pela fórmula do professor.
- Mostra a nota necessária no que falta.
- Soma o ponto extra do comitê na matéria que você escolher.
- Simula a média final em uma régua.
- Trata exame final, com média mínima configurável.
- Registra faltas por data e mostra quantas ainda restam.
- Permite ajustar escala de notas, média, presença mínima e carga de aulas em cada matéria.
- Funciona no celular e no tema escuro.
- Guarda os dados no próprio navegador, com backup em texto.
- Conecta com um bot do Telegram, se você quiser.

## Como usar

Baixe o projeto e abra o `index.html` no navegador. Não precisa instalar nada para usar sem o Telegram.

## Bot do Telegram

Consulte e lance notas e faltas pelo chat. O bot e o site usam os mesmos dados.

| Você manda | O bot faz |
|---|---|
| `/resumo` | Mostra notas e faltas de todas as matérias |
| `cálculo p2 7,5` | Lança a nota e diz quanto falta |
| `faltei cálculo` | Registra um dia de falta |
| `cálculo` | Mostra notas, frequência e o que você precisa |
| `/lembrete` | Liga o resumo de todo domingo às 18h |
| `/site` | Gera um link para abrir no computador |

### Instalação

Você precisa do Node.js 22 e de uma conta gratuita na Cloudflare.

1. No Telegram, fale com o [@BotFather](https://t.me/BotFather), mande `/newbot` e guarde o token. Ele é uma senha: não coloque no código nem mostre a ninguém.
2. Na pasta do projeto:

   ```bash
   npm install
   npx wrangler login
   npm run publicar
   npx wrangler secret put TELEGRAM_TOKEN
   ```

   Na primeira vez, a Cloudflare pede para escolher um endereço `workers.dev`. O último comando pede o token: cole ali.
3. Abra `https://SEU-ENDERECO.workers.dev/configurar`. Quando aparecer "Tudo pronto", mande `/start` para o bot.

Se o token vazar, gere outro no BotFather com `/revoke`, rode de novo o `secret put` e abra `/configurar`.

### Como funciona

```
Telegram ──> /telegram ──┐
                         ├──> Durable Object da pessoa (notas e faltas)
Site ──────> /api/dados ─┘
```

- Cada pessoa que usa o bot tem dados separados, identificados pela conta do Telegram.
- O site só recebe os dados com um acesso assinado, vindo do botão Calculadora ou do comando `/site`.
- `/desconectar` encerra o acesso dos navegadores, e `/apagar` remove os dados.
- Quem administra a conta da Cloudflare controla o servidor. Avise isso se for compartilhar o bot com colegas.

## Testes

Com Node.js 22 ou mais recente:

```bash
npm test
```

## Como as contas são feitas

**Por pesos**: cada tipo entra com a média simples das suas notas. O modelo inicial é provas 70%, ADOs 20% e PI 10%.

**Por fórmula**: use as siglas das notas. `ADO` é a média de todas as ADOs, e `ADO1` é só a primeira.

```
0,3*P1 + 0,4*P2 + 0,2*ADO + 0,1*PI
70%*melhores(2; P1; P2; P3) + 20%*ADO + 10%*PI
```

Funções: `melhores`, `media`, `max`, `min` e `soma`. O interpretador em `js/formula.js` não usa `eval`.

**Nota necessária**: é a menor nota que, repetida em tudo o que falta, atinge a média mínima.

O resultado é arredondado para cima, para a nota exibida ser sempre suficiente. As médias são truncadas: 5,999 aparece como 5,99, e não como 6.

**Ponto do comitê**: somado à média final antes de verificar o exame, sem passar da nota máxima. Vale em uma matéria por vez.

**Exame final**: aprova quando `(média + exame) ÷ 2` atinge a média exigida após o exame.

**Limite de faltas**: `aulas no semestre × (100% − presença mínima)`, arredondado para baixo.

Os valores iniciais (média 6, presença de 75%, 80 aulas) são só um ponto de partida. Confira os da sua faculdade no plano de ensino.

## Estrutura

```
index.html              página
css/estilo.css          visual
js/formula.js           interpretador de fórmulas
js/calculo.js           contas, sem depender da tela
js/dados.js             formato dos dados e resumos, usado pelo site e pelo bot
js/sincronia.js         sincronização com o bot
js/app.js               tela, eventos e armazenamento
telegram/conversa.mjs   o que o bot entende e responde
telegram/worker.mjs     servidor, acesso e armazenamento
testes/                 testes das contas e da conversa
```

## Próximos passos

- [ ] Coeficiente de rendimento do semestre
- [ ] Datas de provas
- [ ] Instalação como aplicativo (PWA)
