# Base Local de Produção — Prêmio Esporte Ceará (Fase 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Migrar a demo local do Prêmio Esporte Ceará para uma base local de produção em TypeScript (`React/Vite` PWA + servidor Node com `node:sqlite`), com importação separada de Autoridades (VVIP/VIP com exibíveis formatados e ID oficial) e Indicados (5 categorias), fila offline persistente com recarregamento PWA e migração explícita preservando tokens `PEC26-...`.

**Architecture:** Projeto unificado em TypeScript dividido em `shared/` (domínio e contratos), `server/` (servidor HTTP/HTTPS + `node:sqlite` em WAL + geração de PDFs/QR/XLSX/ZIP) e `web/` (React + Vite PWA com Service Worker versionado e fila/snapshot em IndexedDB). O servidor local serve o build estático `dist/web/` na mesma porta (`8765`), preservando operação em 1 clique no Windows (`Abrir demo.cmd`) e preparando `sync_outbox` + `external_id` para a Fase 2 (Supabase `supabase-pec` + Vercel) sem acoplar contas nem plugins.

**Tech Stack:** Node.js 22+ (`node:sqlite`, `node:test`, `node:crypto`), TypeScript, React 19, Vite, `pdf-lib`, `qrcode`, `exceljs`, `jszip`, `jsqr`, `pngjs`, `playwright-core`, `pdfjs-dist` (devDep para renderização PDF→PNG no teste E2E sem depender de `pdftoppm`).

**Spec:** `docs/superpowers/specs/2026-12-08-base-local-producao-design.md`

## Global Constraints

- **Isolamento de Contas:** Nunca executar comandos de plugins ou CLIs da Vercel ou Supabase que autentiquem, vinculem ou alterem contas/projetos. Nenhum `.vercel/` ou `projectRef` fixo no repositório.
- **Runtime Windows sem C++:** Usar `node:sqlite` (`DatabaseSync`, WAL) embutido no Node 22+ — proibido adicionar `better-sqlite3` ou módulos nativos `node-gyp`.
- **Invariantes do evento:** Preservar exatamente as 5 categorias de indicados (`Atleta masculino`, `Atleta feminino`, `Atleta masculino PcD`, `Atleta feminino PcD`, `Técnico`), nomes no credenciamento/cerimonial/controle, avisos em tela cheia **exclusivamente** para `Autoridade`, `/tv-estado` e `#tv` **estritamente sem nomes nem hashes**, e rastreabilidade por `station`, `device`, `operator`, `method` e horários.
- **Preservação de tokens & migração explícita:** Nunca expor `token` em texto claro em `/estado` (somente `tokenHash` SHA-256). Migração de `presencas-demo.json` é estritamente explícita (`npm run migrate:json` ou `MIGRATE_FROM_JSON`), transacional e não destrutiva; `DEMO_MODE=0` inicia SQLite vazio.
- **Exibíveis VVIP/VIP:** Convites PDF visuais (`dourado.jpg` / `prata.jpg`) são exclusivos de `Autoridade` (`dourado` para `Very Vip`/`VVIP`, `prata` para `VIP`), com `ID <badgeId>` oficial da planilha na pílula inferior e suporte a edição de nome/cargo/ID/tema mantendo o `token`.
- **Service Worker estritamente *network-only* para APIs:** `/estado`, `/tv-estado`, `/operar`, `/arquivo/*`, `/amostra` e `/saude` nunca são respondidos a partir do cache do SW.
- **Branch de trabalho:** Trabalhar em uma branch separada (ex.: `feat/base-local-ts-sqlite`), nunca direto em `main`.

## Review Focus

1. **Planilha real de Autoridades com linhas vazias, categoria em branco, duplicatas de nome com `Nº` diferente e caracteres `ª`/`–`:** `parseAuthorityWorkbook` deve pular linhas vazias sem falhar, aceitar categoria vazia usando o tema padrão do lote, permitir ao operador editar/desmarcar linhas na prévia em vez de travar o lote inteiro por `Nome|Cargo` repetido (ex.: `006` e `036`), e `credentials.ts` deve renderizar `5ª Região – Ceará.` e cargos de 115+ caracteres sem `?` nem sobreposição. *(Pinado nos Tasks 1, 3 e 6)*
2. **Edição de nome/cargo/ID de uma Autoridade já emitida sem invalidar o QR:** Alterar nome, cargo, `badgeId` ou tema via `editar_pessoa` deve manter o mesmo `token` (`PEC26-...`) para que convites já enviados continuem funcionando. *(Pinado nos Tasks 2 e 4)*
3. **Falha de rede após o servidor já ter gravado a chegada (timeout no retorno):** O cliente gera `clientEventId` antes da tentativa; quando a fila offline reenvia o mesmo `clientEventId`, o servidor responde `200` com `idempotentReplay: true` sem duplicar evento nem exibir falso "Já credenciado". *(Pinado nos Tasks 2, 4 e 5)*
4. **Leitura de QR offline em celular via HTTP por IP (onde `crypto.subtle` é `undefined`):** `sha256Hex` deve cair automaticamente para implementação pura em JS idêntica ao SHA-256 do Node para que o matching por `tokenHash` funcione igual em HTTP e HTTPS. *(Pinado no Task 5)*
5. **PDF legado emitido pela versão anterior (`credenciais.cjs`) lido após migração para SQLite:** Um PDF gerado no formato antigo com token do `presencas-demo.json`, renderizado em PNG e decodificado por `jsQR`, deve registrar **exatamente 1 presença** no servidor SQLite e retornar `duplicate: true` na segunda leitura. *(Pinado no Task 3)*

---

### Task 1: Scaffolding TypeScript/Vite e Camada Compartilhada (`shared/`)

**Files:**
- Modify: `package.json`, `.gitignore`
- Create: `tsconfig.json`, `tsconfig.server.json`, `tsconfig.web.json`, `vite.config.ts`, `.env.example`
- Create: `shared/domain.ts`, `shared/contracts.ts`
- Test: `tests/domain.test.ts`

**Interfaces:**
- Produces (`shared/domain.ts`):
  - `NOMINEE_CATEGORIES: readonly ['Atleta masculino', 'Atleta feminino', 'Atleta masculino PcD', 'Atleta feminino PcD', 'Técnico']`
  - `AUTHORITY_CATEGORY = 'Autoridade'`
  - `type PersonCategory`, `type InvitationTheme = 'dourado' | 'prata'`, `type CallStage = 'Espera' | 'Preparação' | 'Chamada'`
  - `normalizeText(value: string): string`
  - `categoryLabel(category: string): string`
  - `parseNomineeCategory(raw: string): NomineeCategory | null`
  - `inferAuthorityTheme(categoryRaw: string | undefined, fallback: InvitationTheme): InvitationTheme`
  - `formatBadgeId(badgeId: string | null | undefined, numericId: number): string`
  - `authorityDuplicateKey(row: { name: string; role?: string; badgeId?: string }): string`
  - `nomineeDuplicateKey(row: { name: string; team: string; category: string }): string`
  - `extractAuthorityRowsFromTable(headerRow: string[], dataRows: string[][], fallbackTheme: InvitationTheme): AuthorityImportDraft[]`
  - `extractNomineeRowsFromTable(headerRow: string[], dataRows: string[][]): NomineeImportDraft[]`
- Produces (`shared/contracts.ts`):
  - `StationSource`, `PersonDTO` (sem `token`, com `tokenHash`, `badgeId`, `sector`, `vipTier`), `AuditEventDTO` (com `queuedAt?: number | null`), `CallState`, `SnapshotDTO`, `TvSnapshotDTO`, `HealthDTO`, `OperateAction` (`chegada`, `reverter`, `chamada`, `importar`, `importar_indicados`, `editar_pessoa`), `OperateResult`, `OfflineQueueItem`, `OfflineQueueStatus`

- [ ] **Step 1: Criar branch de trabalho e instalar dependências TypeScript/React/Vite**

Criar branch `feat/base-local-ts-sqlite` a partir de `main`. Atualizar `package.json` adicionando dependências de runtime (`react`, `react-dom`) e devDependencies (`typescript`, `vite`, `@vitejs/plugin-react`, `@types/react`, `@types/react-dom`, `@types/node`, `tsx`, `pdfjs-dist`) e scripts (`dev`, `build`, `build:server`, `build:web`, `start`, `typecheck`, `migrate:json`, `test`, `test:interface`). Atualizar `.gitignore` para ignorar `dist/`, `*.sqlite`, `*.sqlite-wal`, `*.sqlite-shm`, `.env`. Criar `tsconfig.json`, `tsconfig.server.json`, `tsconfig.web.json`, `vite.config.ts` e `.env.example` (neutro, sem IDs de conta).

- [ ] **Step 2: Escrever teste falhando em `tests/domain.test.ts`**

Testar:
- `parseNomineeCategory` aceita as 5 categorias exatas e variações (`"Tecnico"`, `"Atleta feminina com deficiência (PcD)"`, `"atleta masculino pcd"`) e retorna `null` para `"Autoridade"` ou `"Outro"`.
- `extractAuthorityRowsFromTable` com a ordem oficial de 6 colunas `['Nº', 'Setor / Vaga autorizada', 'Nome completo', 'Cargo / Função', 'Contato (opcional)', 'Categoria']`: pula linhas totalmente vazias, lê `001` como `badgeId`, `ESTACION. DOCAS (DOURADA)` como `sector`, infere `theme = 'dourado'` para `'Very Vip'` e usa `fallbackTheme` quando `Categoria` está vazia, e preserva duas linhas com mesmo nome mas `Nº` diferentes (`006` e `036`).
- `extractAuthorityRowsFromTable` com formato legado de 2 colunas `['Nome', 'Cargo']`.
- `extractNomineeRowsFromTable` com `['Nome', 'Federação', 'Categoria']` (e alias `Federacao`).
- `formatBadgeId('012', 4)` → `'012'`, `formatBadgeId(null, 0)` → `'001'`.

- [ ] **Step 3: Rodar `node --import tsx --test tests/domain.test.ts` e confirmar falha**

Expected: FAIL (módulo `shared/domain.ts` ainda não existe).

- [ ] **Step 4: Implementar `shared/domain.ts` e `shared/contracts.ts`**

Implementar todas as assinaturas e contratos descritos em Interfaces.

- [ ] **Step 5: Rodar testes e typecheck**

Run: `node --import tsx --test tests/domain.test.ts` e `npx tsc --noEmit -p tsconfig.server.json`
Expected: PASS.

- [ ] **Step 6: Commit**

`git commit -m "feat: adiciona base TypeScript, Vite e camada compartilhada de domínio"`

---

### Task 2: Camada SQLite (`node:sqlite`, WAL), Seed e Migração Explícita de JSON (`server/db/`)

**Files:**
- Create: `server/config.ts`
- Create: `server/db/schema.ts`
- Create: `server/db/seed.ts`
- Create: `server/db/repository.ts`
- Create: `server/db/migrate-json.ts`
- Create: `scripts/migrate-json.ts`
- Test: `tests/repository.test.ts`

**Interfaces:**
- Consumes: `shared/domain.ts`, `shared/contracts.ts`
- Produces:
  - `loadConfig(env?: NodeJS.ProcessEnv): ServerConfig`
  - `openDatabase(dbPath: string): DatabaseSync`
  - `interface EventRepository` e `class SqliteEventRepository` com métodos:
    - `snapshot(): SnapshotDTO`
    - `tvSnapshot(): TvSnapshotDTO`
    - `getPeopleForExport(group: 'autoridades' | 'indicados' | 'todos', id?: number): StoredPerson[]`
    - `operate(action: OperateAction): OperateResult`
    - `close(): void`
  - `migrateLegacyJsonToSqlite(jsonPath: string, dbPath: string): MigrationSummary`

- [ ] **Step 1: Escrever teste falhando em `tests/repository.test.ts`**

Testar:
- `DEMO_MODE=0` cria banco SQLite **vazio** (0 pessoas, `call.stage === 'Espera'`).
- `DEMO_MODE=1` cria banco SQLite com os 22 registros de demonstração (20 indicados nas 5 categorias + 2 autoridades).
- `snapshot()` **nunca** inclui `token`, mas inclui `tokenHash` (SHA-256 hex de 64 chars) para cada pessoa; `tvSnapshot()` contém somente `{ revision, call }`.
- `operate({ type: 'chegada', token, source, clientEventId, queuedAt })`:
  - Primeira vez grava com horário do servidor (`checked_in_at >= queuedAt`), registra `queued_at` no `audit_events` e insere registros em `sync_outbox`.
  - Reenvio com o **mesmo `clientEventId`** retorna `{ idempotentReplay: true }` sem novo evento em `history` e sem `duplicate: true`.
  - Nova leitura com **outro `clientEventId`** retorna `{ duplicate: true }` com mensagem `Já credenciado · ...`.
- `operate({ type: 'reverter', ... })` funciona em `DEMO_MODE=1`, retorna erro `403` em `DEMO_MODE=0`, e `409` se `arrival` mudou.
- `operate({ type: 'importar', ... })` salva `badgeId`, `sector`, `vipTier`, `theme` por linha e gera token `PEC26-...`; `operate({ type: 'editar_pessoa', ... })` altera `name`, `role`, `badgeId`, `theme` **preservando o mesmo `token`**.
- `operate({ type: 'importar_indicados', ... })` valida as 5 categorias, bloqueia categoria inválida (`400`) e duplicata (`409`).
- `migrateLegacyJsonToSqlite`: migra `presencas-demo.json` preservando 100% dos `token` (`PEC26-...`), `id`, `time`, `arrival`, `call`, `revision`, sem alterar o JSON original, e falha com erro claro se o SQLite de destino já tiver registros.

- [ ] **Step 2: Rodar `node --import tsx --test tests/repository.test.ts` e confirmar falha**

Expected: FAIL.

- [ ] **Step 3: Implementar `server/config.ts`, `server/db/schema.ts`, `server/db/seed.ts`, `server/db/repository.ts`, `server/db/migrate-json.ts` e `scripts/migrate-json.ts`**

Usar `node:sqlite` (`DatabaseSync`) com pragmas `WAL`, `synchronous = NORMAL`, `foreign_keys = ON`, `busy_timeout = 5000`, e transações explícitas (`BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK`) em toda mutação.

- [ ] **Step 4: Rodar `node --import tsx --test tests/repository.test.ts` e verificar aprovação**

Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "feat: implementa persistência SQLite (WAL), edição preservando token e migração explícita de JSON"`

---

### Task 3: Geração de Exibíveis VVIP/VIP Formatados (`server/credentials.ts`) e Validação de PDF Legado

**Files:**
- Create: `server/credentials.ts`
- Create: `tests/helpers/pdf-render.ts` (usa `pdftoppm` quando no PATH, fallback automático via `pdfjs-dist` no Playwright)
- Test: `tests/credentials.test.ts`
- Test: `tests/legacy-pdf.test.ts`

**Interfaces:**
- Consumes: `assets/dourado.jpg`, `assets/prata.jpg`, `shared/domain.ts`, `server/db/migrate-json.ts`, `server/db/repository.ts`
- Produces (`server/credentials.ts`):
  - `qrPng(person: CredentialPerson): Promise<Buffer>`
  - `pdfFor(people: CredentialPerson[]): Promise<Buffer>` (somente exibíveis VIP/VVIP formatados)
  - `spreadsheet(people: CredentialPerson[], origin?: string): Promise<Buffer>`
  - `zipFor(people: CredentialPerson[]): Promise<Buffer>`
- Produces (`tests/helpers/pdf-render.ts`):
  - `renderPdfFirstPageToPng(pdfBuffer: Buffer, workDir: string): Promise<Buffer>`

- [ ] **Step 1: Escrever `tests/helpers/pdf-render.ts` e os testes falhando `tests/credentials.test.ts` e `tests/legacy-pdf.test.ts`**

- `tests/credentials.test.ts`:
  - Gera PDFs para casos reais da planilha do usuário:
    1. `001` — `Elmano de Freitas` / `Governador do Estado do Ceará` (`dourado`)
    2. `012` — `Dr. Wander Almeida Timbó` / `Promotor de Justiça e Coordenador do Núcleo do Desporto e Defesa do Torcedor do Ministério Público do Ceará.` (`dourado`)
    3. `022` — `Mauro Carmélio Santos Costa Júnior` / `Presidente da Federação Cearense de Futebol.` (`dourado`)
    4. `023` — `Rennê Mazza` / `Presidente do Conselho Regional de Educação Física da 5ª Região – Ceará.` (`prata`)
  - Valida contagem de páginas, ausência de substituição por `?` nos textos WinAnsi (`ª`, `–`, acentos), e decodifica o QR de cada página renderizada em PNG com `jsQR` confirmando o token exato.
  - Valida que `zipFor` usa o `badgeId` oficial nos nomes dos arquivos (`001 - Elmano de Freitas.pdf`, `012 - Dr Wander Almeida Timbó.pdf`).
- `tests/legacy-pdf.test.ts`:
  - Cria um JSON legado no formato exato de `presencas-demo.json`, gera o PDF **usando o código/formato legado `credenciais.cjs`** (antes da remoção final), migra o JSON para SQLite com `migrateLegacyJsonToSqlite`, renderiza o PDF legado em PNG via `renderPdfFirstPageToPng`, decodifica o QR com `jsQR`, envia `chegada` para o `SqliteEventRepository` e valida:
    - 1ª leitura: registra **exatamente 1 presença** (`history.length === 1`).
    - 2ª leitura: retorna `duplicate: true` (`Já credenciado`) e `history.length` continua `1`.

- [ ] **Step 2: Rodar os testes e confirmar falha**

Run: `node --import tsx --test tests/credentials.test.ts tests/legacy-pdf.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar `server/credentials.ts` com layout balanceado e verificação visual**

Detalhes de formatação exatos medidos em `dourado.jpg` / `prata.jpg` (`327 × 580 pt`):
- Zona **Cargo + Nome**: `[y = 264 .. 338 pt]` (`74 pt` úteis entre a faixa `y = 259` e a caixa do evento `y = 343`):
  - Cargo (`Helvetica` regular, cor `#1c1c1c`, largura máx `284 pt`, até **3 linhas**, tamanho adaptativo `11.5 pt` down to `7.5 pt`).
  - Nome (`HelveticaBold`, cor `#111111`, largura máx `286 pt`, até **2 linhas**, tamanho adaptativo `20 pt` down to `11 pt`).
  - Centralizar o **bloco combinado** `(altura do cargo + gap de 6–8 pt + altura do nome)` verticalmente em `y = 301 pt`, garantindo folga mínima de `5 pt` acima e abaixo.
- Zona **QR Code**: centralizado em `y = 477 pt` (`size = 88 pt`, margem branca limpa, `errorCorrectionLevel: 'M'`).
- Zona **ID inferior**: centralizado dentro da pílula oval em `centerY = 552.5 pt`, largura máx `58 pt`, `HelveticaBold` até `10.5 pt`, texto `'ID ' + formatBadgeId(p.badgeId, p.id)`. No modelo `prata`, preencher um pequeno retângulo arredondado/limpo sutil dentro da pílula para cobrir o artefato `||` do JPEG antes de desenhar o texto.

- [ ] **Step 4: Rodar testes e inspecionar visualmente PNGs gerados dos 4 casos extremos**

Run: `node --import tsx --test tests/credentials.test.ts tests/legacy-pdf.test.ts`
Renderizar os 4 convites de teste em PNG no diretório `scratch/` e abrir com `read_file` para confirmar visualmente alinhamento, legibilidade, QR e ID dentro da pílula.
Expected: PASS + inspeção visual aprovada.

- [ ] **Step 5: Commit**

`git commit -m "feat: formata exibíveis VVIP/VIP com ID oficial e valida PDF legado após migração"`

---

### Task 4: Servidor HTTP/HTTPS Local (`server/index.ts`) e Testes de API

**Files:**
- Create: `server/index.ts`
- Test: `tests/server.test.ts`

**Interfaces:**
- Consumes: `server/config.ts`, `server/db/repository.ts`, `server/db/migrate-json.ts`, `server/credentials.ts`
- Produces:
  - `createAppServer(config?: ServerConfig): { server: http.Server | https.Server; repo: SqliteEventRepository; start(): Promise<{ url: string; port: number }>; stop(): Promise<void> }`
  - Endpoints: `GET /saude`, `GET /estado`, `GET /tv-estado`, `GET /arquivo/:kind/:id?`, `POST /amostra`, `POST /operar`, estáticos de `dist/web/` + `assets/` (`/anton.ttf`, `/premio.png`, `/cigesp.png`, `/manifest.webmanifest`, `/sw.js`).

- [ ] **Step 1: Escrever teste falhando em `tests/server.test.ts`**

Testar sobre servidor real (`PORT=0`, SQLite temporário):
- `GET /saude` retorna `{ ok: true, db: 'sqlite' }`.
- `GET /estado` nunca expõe `token`; `GET /tv-estado` nunca expõe `people`, `history` nem `tokenHash`.
- Concorrência de 2 postos (`Promise.all`), duplicidade, reversão, releitura, estorno `409`, token inválido `400`.
- Reenvio idempotente com mesmo `clientEventId` retorna `200` com `idempotentReplay: true`.
- `POST /operar` `importar` (autoridades com `badgeId`, `sector`, `theme`), `editar_pessoa` (altera nome/cargo/ID mantendo token funcionando no QR), `importar_indicados` (5 categorias + validação).
- `GET /arquivo/pdf/:id` retorna `200` para `Autoridade` e `400` para `Indicado` (garantindo que exibíveis VVIP/VIP sejam exclusivos de autoridades); `GET /arquivo/qr/:id`, `planilha`, `lote` funcionam conforme o grupo.
- `DEMO_MODE=0` inicia vazio e retorna `403` ao tentar `reverter`.
- Inicialização com `MIGRATE_FROM_JSON` preserva tokens legados.

- [ ] **Step 2: Rodar `node --import tsx --test tests/server.test.ts` e confirmar falha**

Expected: FAIL.

- [ ] **Step 3: Implementar `server/index.ts`**

Incluir proteção de origem (`content-type`, `origin`), limite de payload (`1MB` para lotes de até 500), headers `Cache-Control: no-store` em APIs e `no-cache` em `index.html` e `sw.js`, aviso informativo no console caso `presencas-demo.json` exista em startup sem `MIGRATE_FROM_JSON` (sem tocar no arquivo).

- [ ] **Step 4: Rodar `node --import tsx --test tests/server.test.ts` e confirmar aprovação**

Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "feat: adiciona servidor HTTP/HTTPS TypeScript sobre SQLite com API completa"`

---

### Task 5: Armazenamento Offline, Hash Local SHA-256 e Motor de Fila FIFO (`web/src/offline/` + `web/src/api/`)

**Files:**
- Create: `web/src/offline/tokenHash.ts`
- Create: `web/src/offline/queueDb.ts`
- Create: `web/src/offline/syncEngine.ts`
- Create: `web/src/api/client.ts`
- Test: `tests/offline.test.ts`

**Interfaces:**
- Consumes: `shared/contracts.ts`
- Produces:
  - `sha256Hex(input: string): Promise<string>` (usa `crypto.subtle` quando disponível, fallback JS puro idêntico ao SHA-256 padrão)
  - `OfflineStore` (`loadSnapshot`, `saveSnapshot`, `listQueue`, `upsertQueueItem`, `removeQueueItem`, `clearResolvedItems`) sobre `IndexedDB` (`pec26-offline-db`) com fallback em memória/localStorage
  - `SyncEngine` (`enqueueManual`, `enqueueQr`, `drainQueue`, `subscribe`) distinguindo `pending`, `syncing`, `duplicate`, `rejected`
  - `ApiClient` (`fetchState`, `fetchTvState`, `operate`, `fetchSamplePdf`)

- [ ] **Step 1: Escrever teste falhando em `tests/offline.test.ts`**

Testar:
- `sha256Hex` (forçando caminho fallback JS puro) produz exatamente o mesmo hash de `node:crypto` `createHash('sha256')` para tokens `PEC26-...` e strings UTF-8.
- `SyncEngine` offline: enfileira QR usando `tokenHash` para resolver o convidado do snapshot local, impede duplicata local na mesma fila, persiste `status: 'pending'` com `queuedAt` e `clientEventId`.
- `SyncEngine.drainQueue()`: envia em ordem FIFO; remove item em sucesso ou `idempotentReplay`; marca item como `duplicate` em `duplicate: true` e `rejected` em erro `400` **sem travar** a sincronização dos itens seguintes; mantém item `pending` em erro de rede.

- [ ] **Step 2: Rodar `node --import tsx --test tests/offline.test.ts` e confirmar falha**

Expected: FAIL.

- [ ] **Step 3: Implementar `tokenHash.ts`, `queueDb.ts`, `syncEngine.ts` e `client.ts`**

- [ ] **Step 4: Rodar `node --import tsx --test tests/offline.test.ts` e confirmar aprovação**

Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "feat: implementa fila offline persistente, SHA-256 local e sincronização FIFO idempotente"`

---

### Task 6: Interface React + Vite PWA (`web/`)

**Files:**
- Create: `web/index.html`, `web/public/manifest.webmanifest`, `web/public/icon-192.png`, `web/public/icon-512.png`, `web/public/sw.js` (versionado no build via plugin Vite)
- Create: `web/src/main.tsx`, `web/src/App.tsx`, `web/src/styles/app.css`
- Create: `web/src/hooks/useEventApp.ts`
- Create: `web/src/components/ArrivalModal.tsx`, `web/src/components/StationModal.tsx`, `web/src/components/ScannerModal.tsx`, `web/src/components/ImportAuthoritiesModal.tsx`, `web/src/components/ImportNomineesModal.tsx`, `web/src/components/EditAuthorityModal.tsx`, `web/src/components/OfflineQueuePanel.tsx`
- Create: `web/src/views/ReceptionView.tsx`, `web/src/views/CerimonialView.tsx`, `web/src/views/ControlView.tsx`, `web/src/views/CredentialsView.tsx`, `web/src/views/TvView.tsx`

**Interfaces:**
- Consumes: `shared/domain.ts`, `shared/contracts.ts`, `web/src/api/client.ts`, `web/src/offline/*`
- Produces: Build estático PWA completo em `dist/web/` pronto para o servidor local (e futuramente Vercel).

- [ ] **Step 1: Gerar ícones PWA locais (`icon-192.png`, `icon-512.png`) a partir de `assets/premio.png` e configurar manifesto + Service Worker versionado**

Garantir no `vite.config.ts` injeção de versão de build no `sw.js` com precache de todos os arquivos gerados em `dist/web/` + `/anton.ttf`, `/premio.png`, `/cigesp.png`, e regra explícita `network-only` para `/estado`, `/tv-estado`, `/operar`, `/arquivo/`, `/amostra`, `/saude`.

- [ ] **Step 2: Implementar estilos (`web/src/styles/app.css`), estado global (`useEventApp.ts`) e views principais**

Preservar identidade visual (`#1e2951`, `#f3c92f`, `#faf9f5`, fonte `Anton`, responsividade `360px`/`390px`/`1024px+`), adicionando:
- Estados explícitos na Recepção: **Não presente**, **Salvo no aparelho · aguardando base** (badge âmbar tracejado + painel da fila com botão "Sincronizar agora" + revisão de duplicados/rejeitados) e **✓ Presente · confirmado**.
- No Cerimonial: modal `Chegou agora` **exclusivo para `Autoridade`**, exibindo *"Lido offline às HH:MM"* quando `queuedAt` existir.
- Na Galeria (`#credenciais`): separação clara entre **Autoridades (VVIP/VIP — Exibíveis)** e **Indicados (Atletas e Técnicos)**:
  - **Importar autoridades**: lê 6 colunas oficiais (`Nº`, `Setor`, `Nome completo`, `Cargo / Função`, `Contato`, `Categoria`) e 2 colunas legadas; permite **editar Nome, Cargo, ID (`Nº`) e Modelo (Dourado/Prata)** ou desmarcar linhas na prévia; botão **Ver convite** (amostra PDF) por linha; confirma lote.
  - **Editar autoridade** nos cards da galeria (alterar Nome, Cargo, ID e Dourado/Prata preservando QR token).
  - **Importar indicados**: modal separado (`Nome`, `Federação`, `Categoria`) validando as 5 categorias.
  - Links de exibíveis (`Ver convite`, `PDF`, `Baixar lote ZIP`) visíveis apenas no grupo **Autoridades**; Indicados ficam com `QR PNG` e `Planilha com QR` separados.
  - Banner discreto de atualização disponível quando novo Service Worker estiver pronto.

- [ ] **Step 3: Compilar e verificar zero erros de TypeScript e Vite build**

Run: `npm run typecheck` e `npm run build`
Expected: `dist/server/` e `dist/web/` gerados sem erros.

- [ ] **Step 4: Commit**

`git commit -m "feat: migra interface para React + Vite PWA com fila offline e importações separadas"`

---

### Task 7: Testes E2E Completos (PWA Offline + Exibíveis + 2 Postos), Documentação Windows e Limpeza dos Arquivos Legados

**Files:**
- Create: `tests/interface.test.ts`
- Modify: `Abrir demo.cmd`, `README.md`, `Operação da demo.md`, `package.json`
- Delete (somente após todos os testes novos passarem): `servidor.cjs`, `credenciais.cjs`, `app.js`, `vip.js`, `index.html`, `style.css`, `demo.test.cjs`, `interface.test.cjs` *(mantendo `presencas-demo.json` como exemplo de base legada ou fixture de migração se desejado — verificar `git status`)*

**Interfaces:**
- Consumes: Build completo (`dist/server/` + `dist/web/`), `tests/helpers/pdf-render.ts`

- [ ] **Step 1: Escrever `tests/interface.test.ts` cobrindo toda a operação ponta a ponta**

Cenários no mesmo navegador Playwright (Edge/Chrome, viewports `360x800`, `390x800`, `1024x800`):
1. Importa `.xlsx` oficial de **Autoridades** (6 colunas: `Nº`, `Setor`, `Nome completo`, `Cargo / Função`, `Contato`, `Categoria`, incluindo linha vazia separadora, `Very Vip`, cargo longo e nome editável na prévia), confirma lote, edita nome na galeria, baixa o PDF real, renderiza via `renderPdfFirstPageToPng` (`pdftoppm` ou fallback `pdfjs-dist`), lê o QR pela câmera simulada (Posto 1) e por imagem (Posto 2) → confirma 1ª presença, alerta em tela cheia no Cerimonial, `Já credenciado` no Posto 2, reversão e releitura.
2. Importa `.xlsx` de **Indicados** (`Nome`, `Federação`, `Categoria` nas 5 categorias), credencia um atleta, confirma que o Cerimonial **não** abre alerta em tela cheia, e valida `#controle` + `#tv` sem nenhum nome na TV.
3. **Teste PWA Offline + Reload:** no Posto 1 (com Service Worker ativo em `localhost`), ativa `context.setOffline(true)`, executa `page.reload()`, confirma que o PWA carregou offline com o snapshot salvo, realiza leitura/credenciamento de uma Autoridade, verifica badge **"Salvo no aparelho · aguardando base"** (não "Presente"), reconecta (`setOffline(false)`), aguarda drenagem automática da fila, confirma presença gravada no SQLite com `queuedAt` e alerta atrasado no Cerimonial exibindo *"Lido offline às ..."*.
4. Confirma ausência de overflow horizontal (`scrollWidth <= innerWidth`) em `360px` e `errors.length === 0`.

- [ ] **Step 2: Atualizar `Abrir demo.cmd`, `README.md` e `Operação da demo.md`**

Atualizar `Abrir demo.cmd` para rodar `npm run build` automaticamente se `dist/server/index.js` ou `dist/web/index.html` não existir e iniciar `node dist/server/index.js`. Documentar no `README.md` e `Operação da demo.md`:
- Planilha de Autoridades (6 colunas, Dourado = VVIP, edição de nome/cargo/ID) e Planilha de Indicados (3 colunas, 5 categorias).
- `DEMO_MODE=0` (base limpa) e `npm run migrate:json` (preservando tokens `PEC26-...`).
- PWA e fila offline no celular.
- Próxima etapa (Fase 2: Supabase `supabase-pec` + Vercel).

- [ ] **Step 3: Remover arquivos legados obsoletos da raiz (mantendo fixture em `tests/legacy-pdf.test.ts` independente de `credenciais.cjs` após migrar o gerador legado para fixture controlada no teste)**

Garantir que `tests/legacy-pdf.test.ts` embuta a função exata de geração de PDF da versão anterior como fixture de regressão para continuar provando compatibilidade com PDFs antigos mesmo após remover `credenciais.cjs`.

- [ ] **Step 4: Rodar verificação completa final**

Run:
- `npm run typecheck`
- `npm run build`
- `npm test`
- `npm run test:interface`

Expected: 100% PASS, zero erros, zero warnings críticos.

- [ ] **Step 5: Commit final da branch**

`git commit -m "feat: conclui testes E2E PWA offline, atualiza documentação e limpa arquivos legados"`
