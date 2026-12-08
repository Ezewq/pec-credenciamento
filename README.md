# Prêmio Esporte Ceará · Credenciamento

Aplicativo PWA com servidor local em TypeScript e SQLite (`node:sqlite`, WAL) para emitir exibíveis VVIP/VIP, gerenciar indicados, registrar chegadas (inclusive com fila offline no celular) e controlar a chamada na TV. Durante o evento ou ensaio, um notebook executa o servidor e os aparelhos acessam a mesma base pelo Wi-Fi local.

## Abrir no Antigravity em outro computador

Instale Git e Node.js 22 ou superior. No terminal, clone o projeto:

```sh
git clone https://github.com/Ezewq/PEC-credenciamento.git
cd PEC-credenciamento
```

No Antigravity, abra a **pasta clonada**, onde está o arquivo `package.json`. No terminal dessa pasta:

```sh
npm ci
npm run build
npm start
```

Abra [o credenciamento neste computador](http://localhost:8765/#recepcao). Mantenha o terminal aberto enquanto usa o sistema; para encerrar, pressione **Ctrl+C**. No Windows, o atalho **Abrir demo.cmd** compila automaticamente (se necessário) e inicia o servidor para a equipe de operação.

## Modos de base e migração de dados legados

- **Ensaio (`DEMO_MODE=1`, padrão):** se `evento.sqlite` ainda não existir, cria a base com os dados fictícios de demonstração e permite reversões na recepção.
- **Evento real (`DEMO_MODE=0`):** se `evento-producao.sqlite` (ou `EVENT_DB`) ainda não existir, inicia a base **vazia**, pronta para importar as planilhas oficiais de Autoridades e Indicados, e bloqueia reversões no servidor.
- **Migração explícita preservando tokens (`PEC26-...`):** para migrar uma base legada `presencas-demo.json` para SQLite sem invalidar PDFs já enviados, execute:

```sh
npm run migrate:json -- presencas-demo.json evento.sqlite
```

A migração é transacional e **não altera** o arquivo `presencas-demo.json` original.

## Planilhas suportadas

1. **Autoridades (VVIP / VIP — exibíveis dourado e prata):**
   - Em **Credenciais → Importar autoridades**, selecione uma planilha `.xlsx` (aba `Autoridades` tem prioridade).
   - Aceita o formato oficial de 6 colunas na ordem **`Nº` · `Setor / Vaga autorizada` · `Nome completo` · `Cargo / Função` · `Contato (opcional)` · `Categoria`** e também planilhas simples de 2 colunas (`Nome`, `Cargo`).
   - Linhas vazias são ignoradas. **`Very Vip` / `VVIP`** seleciona automaticamente o modelo **Dourado** e **`VIP`** o modelo **Prata**; o `Nº` oficial aparece centralizado na pílula inferior (`ID 001`).
   - Na prévia e nos cards da galeria (**Editar**), é possível ajustar nome, cargo, ID e modelo mantendo o QR Code original intacto.
2. **Indicados (atletas e técnicos — separados dos exibíveis):**
   - Em **Credenciais → Importar indicados**, selecione uma planilha `.xlsx` (aba `Indicados` ou `Atletas`) com as colunas **`Nome`**, **`Federação`** e **`Categoria`** (aceitando as 5 categorias oficiais: `Atleta masculino`, `Atleta feminino`, `Atleta masculino PcD`, `Atleta feminino PcD` e `Técnico`).
   - Indicados não geram exibíveis VVIP/VIP e não disparam alerta em tela cheia no Cerimonial.

## PWA e fila offline no celular

- Em `localhost` ou HTTPS com certificado confiável no Wi-Fi local, o aplicativo instala o Service Worker (`sw.js`) e armazena em `IndexedDB` o último estado conhecido e a fila de credenciamentos offline.
- Leituras realizadas sem sinal ficam destacadas como **Salvo no aparelho · aguardando base** e sincronizam em ordem FIFO (com idempotência por `clientEventId`) assim que a conexão retorna, sem perder nem duplicar presenças.
- Na tela do **Cerimonial**, chegadas de autoridades registradas offline também disparam o aviso em tela cheia com a indicação **Lido offline às HH:MM**.
- A tela da **TV** (`#tv` / `/tv-estado`) exibe apenas estágio, federação, categoria e orientação, **sem expor nomes individuais**.

O passo a passo de HTTPS, envio dos convites e ensaio sem internet está no [guia de operação](Opera%C3%A7%C3%A3o%20da%20demo.md).

## Estrutura do código

| Onde trabalhar | Responsabilidade |
|---|---|
| `shared/` | Categorias canônicas, normalização de planilhas, formatação de ID e contratos de API/fila. |
| `server/` | Servidor HTTP/HTTPS (`index.ts`), banco SQLite em modo WAL (`db/`), migração JSON e geração de PDF/QR/XLSX/ZIP (`credentials.ts`). |
| `web/` | Interface PWA em React + Vite + TypeScript, Service Worker (`public/sw.js`) e fila offline (`src/offline/`). |
| `scripts/` | Utilitário CLI de migração explícita (`migrate-json.ts`). |
| `tests/` | Testes automatizados de domínio, SQLite, PDFs/exibíveis, PDF legado, API, fila offline e E2E Playwright. |

### Validar alterações

```sh
npm run typecheck
npm run build
npm test
npm run test:interface
```

`npm test` valida regras de domínio, SQLite/WAL, migração preservando tokens, formatação dos exibíveis, compatibilidade com PDF da versão anterior, API HTTP e fila offline. `npm run test:interface` roda a suíte E2E no **Microsoft Edge** (ou `TEST_BROWSER=chrome`) usando `pdftoppm` quando disponível ou `pdfjs-dist` como fallback nativo, incluindo teste de recarregamento offline do PWA.

### Deploy na Vercel + Supabase (nuvem)

O projeto publica automaticamente pela branch `main` na Vercel ([pec-credenciamentov1.vercel.app](https://pec-credenciamentov1.vercel.app/)) usando `vercel.json` e rotas Serverless (`api/*.ts`) conectadas ao Supabase (`PEC-credenciamento`).

1. No Supabase, aplique as migrações em `supabase/migrations/`.
2. Na Vercel (**Settings → Environment Variables**), preencha as variáveis listadas em [`.env.vercel.example`](.env.vercel.example) (usando a chave `service_role` / `sb_secret` do Supabase em `SUPABASE_SERVICE_ROLE_KEY`).
3. Para sincronizar o notebook local (SQLite) com a base na nuvem sempre que houver internet, preencha `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` no `.env` local.

### Próxima etapa / Boas práticas

Preserve sempre os tokens `PEC26-...` já emitidos em qualquer migração ou importação de dados.
