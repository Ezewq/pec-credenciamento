# Design: Base Local de Produção — Prêmio Esporte Ceará (Fase 1)

**Data:** 2026-12-08  
**Abordagem escolhida:** Abordagem A — Projeto unificado em TypeScript (`React/Vite` PWA + servidor Node com `node:sqlite`)  
**Fase seguinte (fora deste escopo):** Integração com Supabase (autenticação, dados e sincronização na nuvem) e Vercel (painel administrativo), a serem configurados posteriormente em **outras contas** do usuário.

---

## 1. Intenção e Motivação

A demonstração atual (`PEC-credenciamento`) validou o fluxo operacional do Prêmio Esporte Ceará em JavaScript puro, Node.js e um arquivo JSON (`presencas-demo.json`). Para o evento real, o sistema precisa rodar de forma confiável no notebook Windows da equipe na rede Wi-Fi local (inclusive sem internet), suportando múltiplos celulares como **PWA instalável e resiliente a quedas de Wi-Fi** (incluindo recarregamento da página), permitindo importar tanto **Autoridades** quanto **Indicados (atletas e técnicos)** separadamente, sem perder leituras nem corromper dados sob concorrência, e mantendo 100% de compatibilidade com convites PDF/QR já emitidos (`PEC26-...`).

Esta Fase 1 constrói a **base local de produção** em TypeScript + React/Vite (PWA) + SQLite nativo + fila offline persistente no celular, já estruturada em camadas desacopladas e prontas para receber Supabase e Vercel na Fase 2 sem retrabalho.

---

## 2. Objetivos, Não-Objetivos e Anti-Objetivos

### Objetivos
1. **Arquitetura unificada em TypeScript**: migrar servidor, regras de domínio e interface para TypeScript (`shared/`, `server/`, `web/`) com frontend em React + Vite (PWA) e build estático servido pelo próprio servidor local na mesma porta (`8765`).
2. **Persistência transacional em SQLite no notebook**: substituir `presencas-demo.json` por SQLite via módulo nativo `node:sqlite` (`DatabaseSync`, modo WAL), eliminando dependência de compilação nativa C++ no Windows.
3. **Importação separada de Autoridades e Indicados (`.xlsx`) + inicialização limpa em modo real**:
   - Manter importação de **Autoridades** (`Nome`, `Cargo`, aba `Autoridades`) e adicionar importação dedicada e separada de **Indicados** (`Nome`, `Federação`, `Categoria`, aba `Indicados`, validando as 5 categorias oficiais).
   - Em `DEMO_MODE=0` (modo evento real), um banco SQLite novo inicia **vazio** (sem atletas ou autoridades fictícios). Em `DEMO_MODE=1` (padrão de ensaio), um banco SQLite novo inicia populado com o conjunto de demonstração.
4. **Migração explícita e não destrutiva de dados legados preservando tokens**: oferecer migração explícita a partir de `presencas-demo.json` preservando integralmente todos os `token` (`PEC26-...`), `id`, `arrival`, `origin`, `call`, `revision` e `history`, sem modificar o arquivo JSON original.
5. **Validação obrigatória de PDF legado**: provar em teste automatizado que um PDF de convite emitido pela versão anterior (com token `PEC26-...` migrado) registra **exatamente uma presença** na nova base SQLite, e que uma segunda leitura retorna `Já credenciado` (`duplicate: true`).
6. **PWA com funcionamento offline completo e fila persistente por celular**:
   - Manifesto Web (`manifest.webmanifest`), ícones locais e Service Worker versionado com precache do app shell e assets estáticos, garantindo que o celular consiga até **recarregar ou reabrir o app com o Wi-Fi fora** (em HTTPS confiável ou `localhost`), enquanto rotas de API permanecem *network-only* no SW.
   - Persistir em `IndexedDB` tanto o último snapshot de `/estado` (para busca manual e leitura offline) quanto a fila de check-ins com chave de idempotência (`clientEventId`), diferenciando visual e semanticamente **"Salvo no aparelho · aguardando base"** de **"Presença confirmada na base"**, drenando automaticamente ao reconectar sem duplicar nem travar a fila.
7. **Preservar todos os invariantes operacionais**:
   - As 5 categorias de indicados: `Atleta masculino`, `Atleta feminino`, `Atleta masculino PcD`, `Atleta feminino PcD`, `Técnico` (mais `Autoridade` para convidados VIP).
   - Separação clara entre **Indicados** e **Autoridades** na importação, no credenciamento, na galeria, nos avisos e no controle de chamada.
   - Nomes visíveis no credenciamento, cerimonial, controle de chamada (equipe) e galeria de credenciais.
   - Avisos em tela cheia (`Chegou agora`) **exclusivamente para `Autoridade`** na tela do Cerimonial (com opção local de silenciar por aparelho).
   - Tela de **TV (`#tv` e `/tv-estado`) estritamente sem nomes individuais** (apenas estágio, federação, categoria e orientação).
   - Rastreabilidade completa por `station` (posto), `device` (identificador da instalação) e `operator` (operador), além de `method` (`QR` ou `Manual`), horário de confirmação e horário original de leitura offline quando aplicável.
   - Downloads de PDF individual, PNG do QR, ZIP por grupo e planilha `.xlsx` com QR incorporado, mantendo amostra sem validade (`AMOSTRA-SEM-VALIDADE`) e modelos `dourado` e `prata`.
   - Identidade visual preservada (`#1e2951`, `#f3c92f`, `#faf9f5`, fonte `Anton`, logos `premio.png`, `cigesp.png` e fundos `dourado.jpg` / `prata.jpg`).
8. **Pronto para Fase 2 (Supabase + Vercel) sem acoplamento de conta**: abstração de repositório e tabela `sync_outbox` no SQLite, mantendo o código 100% neutro de conta/projeto.
9. **Testes reproduzíveis no Windows**: `npm test` cobrindo API, SQLite, migração, PDF legado, importação de indicados/autoridades e idempotência offline; `npm run test:interface` funcionando com `pdftoppm` quando presente e com fallback puro em JS/Playwright (`pdfjs-dist`) quando `pdftoppm` não estiver no `PATH`, incluindo teste de recarregamento offline do PWA.

### Não-Objetivos (Fase 1)
- Conectar, provisionar ou fazer deploy em Supabase ou Vercel.
- Implementar autenticação real de usuários/OAuth/RBAC (a identificação declarada de posto + operador continua na Fase 1; Supabase Auth entra na Fase 2).
- Sincronização em tempo real multi-notebook (continua 1 notebook como base autoritativa do evento).

### Anti-Objetivos (falha mesmo que o código funcione)
- **Usar plugins/CLIs da Vercel ou Supabase para vincular, alterar, provisionar ou fazer deploy** (o projeto será conectado depois a **outras contas** do usuário; qualquer vínculo automático ou alteração nas contas logadas localmente causaria problemas).
- Regenerar ou invalidar tokens `PEC26-...` durante a migração de dados.
- Exibir um registro salvo apenas na fila offline do celular como "Presente / Confirmado" antes da confirmação da base SQLite.
- Servir `/estado` ou `/tv-estado` em cache enganoso pelo Service Worker como se estivesse online.
- Vazar nomes individuais ou tokens/hashes em `/tv-estado` ou na tela `#tv`, ou expor `token` em texto claro em `/estado`.
- Disparar alerta em tela cheia no cerimonial para atletas ou técnicos.
- Exigir compilador C++ (`node-gyp` / Visual Studio Build Tools) no notebook Windows da operação.

---

## 3. Restrições Críticas

1. **Isolamento de Contas (Vercel & Supabase):** Nenhuma pasta `.vercel/`, nenhum `projectRef` fixo, nenhum comando de plugin/CLI da Vercel ou Supabase que autentique, vincule ou modifique contas/projetos. Toda futura configuração de nuvem entrará via variáveis de ambiente padrão (`.env.example` documentado, nunca credenciais reais).
2. **Migração estritamente explícita e preservação de tokens:** A migração a partir de `presencas-demo.json` **nunca** roda automaticamente sem comando. Ela só ocorre quando acionada explicitamente via `npm run migrate:json -- [origem.json] [destino.sqlite]` ou variável `MIGRATE_FROM_JSON=<caminho>`. Na inicialização normal sem `MIGRATE_FROM_JSON`, se `evento.sqlite` não existir, o servidor cria um banco SQLite novo (populado se `DEMO_MODE=1`, vazio se `DEMO_MODE=0`) e, se detectar `presencas-demo.json` no diretório, apenas registra um aviso informativo no console indicando o comando de migração. O JSON original nunca é modificado nem removido.
3. **Runtime e operação local:** Node.js 22+ (validado em `v24.22.1`) com `node:sqlite` embutido. Preserva as variáveis de ambiente já documentadas em `Operação da demo.md`: `PORT`, `EVENT_HOST`, `TLS_CERT`, `TLS_KEY`, `DEMO_MODE`, além de `EVENT_DB` (caminho do SQLite, padrão `evento.sqlite`) e `MIGRATE_FROM_JSON`. O atalho `Abrir demo.cmd` continua iniciando a operação em um clique no Windows.
4. **Fluxo Git:** Alterações feitas em branch de trabalho (preservando `main` íntegra até revisão/merge).

---

## 4. Abordagens Consideradas

| Abordagem | Resumo | Trade-offs | Decisão |
|---|---|---|---|
| **A — Projeto unificado em TS (`React/Vite` PWA + Node `node:sqlite`)** | Único `package.json` com `shared/`, `server/` e `web/`. Build estático servido pelo próprio servidor local (1 comando, 1 porta) e reaproveitável na Vercel depois. | Entrega o salto completo de stack de uma vez (mais arquivos nesta etapa), mas elimina retrabalho e não exige compilação nativa C++ no Windows. | **Escolhida pelo usuário** |
| **B — Incremental (SQLite + fila no JS atual, React depois)** | Troca apenas persistência e adiciona fila offline em `app.js`/`vip.js`, migrando para React/TS em uma segunda etapa. | Menor mudança inicial, mas obriga a implementar e testar fila offline, PWA e importação duas vezes. | Descartada |
| **C — Monorepo workspaces + `better-sqlite3`** | Workspaces separados (`apps/*`, `packages/*`) com driver SQLite nativo externo. | Complexidade extra para operação em notebook único e risco de quebra binária em atualizações do Node no Windows. | Descartada |

---

## 5. Desenho Técnico (Abordagem A)

### 5.1 Estrutura de Pastas
```text
PEC-credenciamento/
├── assets/                   # Preservados intactos (anton.ttf, premio.png, cigesp.png, dourado.jpg, prata.jpg)
├── shared/                   # Tipos e regras puras compartilhadas entre server e web
│   ├── domain.ts             # Categorias, aliases de categoria, temas, estágios da TV, normalização e chaves de duplicata
│   └── contracts.ts          # Payloads de API (/estado, /tv-estado, /operar, /amostra) e tipos da fila offline
├── server/                   # Backend local em TypeScript (compilado para dist/server/)
│   ├── index.ts              # HTTP/HTTPS server, rotas estáticas (dist/web + assets + SW) e API
│   ├── config.ts             # Env vars (PORT, TLS_CERT, TLS_KEY, DEMO_MODE, EVENT_DB, MIGRATE_FROM_JSON)
│   ├── db/
│   │   ├── schema.ts         # DDL SQLite (WAL, foreign keys, índices)
│   │   ├── repository.ts     # Interface EventRepository + SqliteEventRepository
│   │   ├── seed.ts           # Dados iniciais da demo (usado apenas em DEMO_MODE=1 com banco novo)
│   │   └── migrate-json.ts   # Migração explícita e não destrutiva de presencas-demo.json -> SQLite preservando tokens
│   └── credentials.ts        # Geração de QR PNG, PDF (dourado/prata), XLSX com QR e ZIP (portado de credenciais.cjs)
├── web/                      # Frontend React + Vite + TypeScript (PWA, build em dist/web/)
│   ├── index.html
│   ├── public/
│   │   └── manifest.webmanifest (+ ícones PWA derivados da marca)
│   ├── src/
│   │   ├── main.tsx          # Registro do Service Worker e boot React
│   │   ├── sw.ts             # Service Worker versionado (precache app shell/assets, network-only para APIs)
│   │   ├── App.tsx           # Roteamento por hash (#recepcao, #cerimonial, #controle, #credenciais, #tv)
│   │   ├── api/client.ts     # Cliente HTTP com timeouts, detecção de rede e envio idempotente (clientEventId)
│   │   ├── offline/
│   │   │   ├── queueDb.ts    # IndexedDB: store `queue` + store `snapshots` (com fallback seguro)
│   │   │   ├── tokenHash.ts  # SHA-256 local do QR lido para identificação offline sem expor tokens
│   │   │   └── syncEngine.ts # Drenagem FIFO, retry ao reconectar, estados confirmado/duplicado/rejeitado
│   │   ├── hooks/            # Polling, conexão, estação/operador, alertas de autoridades, status do SW
│   │   ├── components/       # Header, Hero, Nav, Stats, Modais (Arrival, Station, Scanner, ImportAutoridades, ImportIndicados, OfflineQueue)
│   │   ├── views/            # ReceptionView, CerimonialView, ControlView, CredentialsView, TvView
│   │   └── styles/           # Identidade visual preservada + badges de fila offline e alertas de atualização
├── tests/
│   ├── legacy-pdf.test.ts    # Valida que PDF gerado no formato anterior registra exatamente 1 presença após migração
│   ├── server.test.ts        # API, SQLite, DEMO_MODE=0 vazio, import indicados/autoridades, concorrência, duplicidade, reversão, idempotência offline, exports, /tv-estado
│   └── interface.test.ts     # E2E Playwright (importação XLSX autoridades + indicados -> PDF -> QR câmera/arquivo -> 2 postos -> fila offline + reload PWA offline -> TV)
├── scripts/
│   └── migrate-json.ts       # CLI explícita: npm run migrate:json -- [origem.json] [destino.sqlite]
├── Abrir demo.cmd            # Atualizado para iniciar build/servidor local em 1 clique no Windows
├── .env.example              # Documentação neutra de env vars (local + placeholders futuros para Fase 2)
├── package.json
├── tsconfig.json
└── vite.config.ts
```

*(Os arquivos antigos da demo na raiz — `servidor.cjs`, `credenciais.cjs`, `app.js`, `vip.js`, `index.html`, `style.css`, `demo.test.cjs`, `interface.test.cjs` — só serão removidos depois que toda a nova suíte de testes passar, preservando uma fixture verificada de PDF legado no formato anterior.)*

### 5.2 Modelo de Dados SQLite (`node:sqlite`, WAL)
Pragmas iniciais obrigatórios na abertura do banco:
- `PRAGMA journal_mode = WAL;`
- `PRAGMA synchronous = NORMAL;`
- `PRAGMA foreign_keys = ON;`
- `PRAGMA busy_timeout = 5000;`

Tabelas:
1. **`meta`**: chave/valor (`revision INTEGER`, `schema_version`, `event_id` UUID, `migrated_from`, `migrated_at`).
2. **`call_state`**: linha única (`id = 1 CHECK (id = 1)`, `stage TEXT NOT NULL`, `team TEXT`, `category TEXT`, `updated_at INTEGER NOT NULL`).
3. **`people`**:
   - `id INTEGER PRIMARY KEY` (preserva exatamente os IDs numéricos legados para manter `ID 001`, nomes de arquivos e links).
   - `external_id TEXT UNIQUE NOT NULL` (UUID estável para futura sincronização com Supabase).
   - `name TEXT NOT NULL`
   - `role TEXT` (para `Autoridade`)
   - `team TEXT NOT NULL` (`Cerimonial` para autoridades; nome da federação para indicados)
   - `category TEXT NOT NULL` (uma das 5 categorias canônicas ou `Autoridade`)
   - `theme TEXT NOT NULL DEFAULT 'dourado'` (`dourado` | `prata`)
   - `token TEXT UNIQUE NOT NULL` (`PEC26-<32 hex>` preservado em migrações)
   - `checked_in_at INTEGER NOT NULL DEFAULT 0` (horário autoritativo do servidor; correspondente a `time` na API)
   - `arrival_id TEXT` (UUID da presença ativa; `NULL` quando não presente)
   - `origin_device TEXT`, `origin_station TEXT`, `origin_operator TEXT`
   - `updated_at INTEGER NOT NULL`
4. **`audit_events`** (histórico imutável + controle de idempotência):
   - `id INTEGER PRIMARY KEY AUTOINCREMENT`
   - `event_id TEXT UNIQUE NOT NULL` (UUID)
   - `client_event_id TEXT UNIQUE` (UUID enviado pelo celular — garante idempotência em reenvios da fila offline)
   - `revision INTEGER NOT NULL`
   - `person_id INTEGER NOT NULL REFERENCES people(id)`
   - `type TEXT NOT NULL` (`chegada` | `reverter`)
   - `method TEXT NOT NULL` (`QR` | `Manual`)
   - `occurred_at INTEGER NOT NULL` (**horário autoritativo do servidor** no momento da gravação — decisão técnica para imunidade a relógios desajustados nos celulares)
   - `queued_at INTEGER` (horário original da leitura no celular quando veio da fila offline; `NULL` se online)
   - `source_device TEXT NOT NULL`, `source_station TEXT NOT NULL`, `source_operator TEXT NOT NULL`
5. **`sync_outbox`** (preparação silenciosa para Fase 2 — Supabase):
   - `id INTEGER PRIMARY KEY AUTOINCREMENT`
   - `entity_type TEXT NOT NULL` (`person` | `audit_event` | `call_state`)
   - `entity_id TEXT NOT NULL`
   - `operation TEXT NOT NULL` (`upsert`)
   - `payload_json TEXT NOT NULL`
   - `created_at INTEGER NOT NULL`
   - `synced_at INTEGER` (`NULL` até a Fase 2 ativar sincronização)

### 5.3 Importação Separada: Autoridades (VVIP/VIP) vs. Indicados (`.xlsx`) e Formatação dos Exibíveis
A galeria (`#credenciais`) oferece dois fluxos separados, respeitando a separação operacional do evento:

1. **Importar autoridades (VIP / VVIP — únicos com convites exibíveis dourado/prata):**
   - Aba prioritária: `Autoridades` (ou primeira aba).
   - Suporta o formato oficial de 6 colunas na ordem **`Nº` (ID) · `Setor / Vaga autorizada` · `Nome completo` · `Cargo / Função` · `Contato (opcional)` / `Email` · `Categoria`**, além de manter retrocompatibilidade com planilhas simples de 2 colunas (`Nome`, `Cargo`).
   - Foca nas colunas principais (`ID`/`Nº`, `Nome`, `Cargo`, `Categoria`), guardando `Setor` como metadado opcional e ignorando `Contato`/`Email` no convite. Pula linhas vazias/separadoras automaticamente.
   - **Regra dos exibíveis:** os convites visuais (`dourado.jpg` / `prata.jpg`) são **somente para Autoridades (VVIP/VIP)** — **Dourado para VVIP (`Very Vip` / `VVIP`)** e **Prata para VIP**, preenchidos automaticamente pela coluna `Categoria` (com opção de ajustar linha a linha ou escolher o padrão do lote quando `Categoria` vier em branco).
   - **ID embaixo + alteração de nome/cargo/ID:** o `Nº` oficial da planilha (ex.: `001`, `012`, `040`) é preservado em `badge_id` e impresso centralizado dentro da **pílula inferior** do convite (`ID 001`). Na prévia de importação e na galeria, o operador pode **alterar nome, cargo, ID e modelo (Dourado/Prata)** — preservando o token QR `PEC26-...` já emitido — e desmarcar linhas que não devam ser importadas (ex.: entradas repetidas ou não-VVIP).
   - **Formatação rigorosa do PDF (`credentials.ts`):** bloco balanceado de **Cargo** (até 3 linhas) + **Nome** (até 2 linhas) centralizado verticalmente no espaço exato entre a faixa superior (`y = 259pt`) e a caixa do evento (`y = 343pt`), com suporte completo a acentos/símbolos portugueses (`ª`, `º`, `–`), QR Code centralizado entre `y = 425pt` e `y = 529pt`, e `ID <badgeId>` centralizado na pílula inferior (`y = 552.5pt`). Toda geração de PDF deve ser verificada visualmente com nomes e cargos curtos e longos reais.
2. **Importar indicados (atletas e técnicos — separados dos exibíveis VVIP):**
   - Aba prioritária: `Indicados` (ou `Atletas`, ou primeira aba).
   - Cabeçalhos obrigatórios na linha 1: `Nome`, `Federação` (aceita `Federacao` / `Modalidade`) e `Categoria`.
   - Validação de `Categoria` contra as **5 categorias canônicas** (aceitando variações comuns sem acento/maiúsculas e rótulos por extenso como `Atleta feminina com deficiência (PcD)` → `Atleta feminino PcD`, `Tecnico` → `Técnico`; rejeitando valores fora das 5 categorias com mensagem clara linha a linha).
   - Detecção de duplicata: `normal(name)|normal(team)|normal(category)` entre indicados.
   - Indicados **não** usam o exibível dourado/prata de VVIP; permanecem separados no credenciamento, cerimonial (sem alerta em tela cheia), controle de chamada e lista/QR da galeria.
   - Operações no `/operar`: `importar` (autoridades), `importar_indicados` (indicados) e `editar_pessoa` (alterar nome, cargo, `badgeId` e tema de uma autoridade mantendo `token`).

### 5.4 Migração Explícita de `presencas-demo.json` (Preservação de Tokens)
- Acionada **somente** por `npm run migrate:json -- [origem.json] [destino.sqlite]` ou `MIGRATE_FROM_JSON=<caminho>`.
- **Regras de segurança:**
  - Falha com erro claro se o SQLite de destino já contém registros (evitando sobrescrita acidental).
  - Copia integralmente `people` preservando `id`, `name`, `role`, `team`, `category`, `theme`, `token` (`PEC26-...`), `time -> checked_in_at`, `arrival -> arrival_id` e `origin`, além de `call`, `revision` e `history`.
  - Executa em transação única (`BEGIN ... COMMIT`): qualquer inconsistência faz `ROLLBACK` total.
  - **Não altera nem apaga** o JSON original.
  - Em `DEMO_MODE=0`, se `evento.sqlite` não existe e `MIGRATE_FROM_JSON` não foi informado, cria banco SQLite **vazio** (sem seed fictício). Em `DEMO_MODE=1`, cria banco SQLite com o seed de demonstração. Em ambos os casos, se `presencas-demo.json` existir na pasta, imprime um aviso no terminal informando o comando de migração sem tocar no arquivo.

### 5.5 Contrato de API, Segurança de Tokens e Cerimonial
- `GET /estado` → `{ revision, call, demo, history, people }`:
  - **Nunca** expõe `token` em texto claro.
  - *(Decisão técnica)* Cada pessoa em `/estado` inclui `tokenHash` (SHA-256 hex do `token`, unidirecional sobre 128 bits de entropia). Isso permite ao PWA identificar localmente quem pertence a um QR lido offline, exibir o nome e o badge *"Salvo no aparelho"* no card certo e evitar leituras repetidas offline — sem vazar tokens forjáveis.
  - Cada item de `history` inclui `queuedAt?: number` quando originado da fila offline.
- `GET /tv-estado` → `{ revision, call }` (**nunca** inclui `people`, `history` nem `tokenHash`).
- `GET /saude` → `{ ok: true, revision, db: 'sqlite', mode: demo ? 'demo' : 'evento' }`.
- `GET /arquivo/:kind/:id?` (`qr`, `pdf`, `planilha`, `lote`, query `grupo=autoridades|indicados|todos` e `ver`).
- `POST /amostra` → aceita autoridade (`name`, `role`, `theme`) ou indicado (`name`, `team`, `category`, `theme`) e gera PDF com `token: 'AMOSTRA-SEM-VALIDADE'`.
- `POST /operar`:
  - `chegada`: `{ type: 'chegada', token | id, source, clientEventId?, queuedAt? }`:
    - **Idempotência:** se `clientEventId` já existe em `audit_events`, retorna `200` com `{ ...snapshot(), idempotentReplay: true, message }` sem gravar novamente.
    - **Duplicidade real:** se a pessoa já tem `checked_in_at > 0` por outro evento, retorna `200` com `{ ...snapshot(), duplicate: true, message: 'Já credenciado · ...' }`.
    - **Nova chegada:** grava em transação com `checked_in_at = Date.now()` e `occurred_at = Date.now()` (horário do servidor) e salva `queued_at = queuedAt ?? null`, atualiza `sync_outbox` e `meta.revision++`.
  - **Alerta atrasado no Cerimonial *(decisão técnica)*:** quando uma `Autoridade` enfileirada offline sincroniza após a reconexão, o Cerimonial **dispara o modal em tela cheia `Chegou agora`** normalmente (para nunca perder a chegada de um VIP), exibindo o horário original da leitura offline junto ao cargo (`"Lido offline às HH:MM"`).
  - `reverter`, `chamada`, `importar`, `importar_indicados`: preservam validações, conflito otimista (`409` por `revision` em `chamada` e por `arrival` em `reverter`) e bloqueio de reversão quando `DEMO_MODE=0`.

### 5.6 PWA e Fila Offline Persistente no Celular (`web/src/sw.ts` + `web/src/offline/`)
- **PWA (`manifest.webmanifest` + Service Worker):**
  - Manifesto com nome *"Prêmio Esporte Ceará · Operação"*, `display: "standalone"`, `theme_color: "#1e2951"`, `background_color: "#faf9f5"` e ícones locais gerados a partir dos assets do projeto (zero dependência externa).
  - Service Worker versionado por build (`CACHE_NAME = 'pec-shell-<buildHash>'`):
    - Faz precache na instalação de `index.html`, bundles JS/CSS do Vite e assets locais (`/anton.ttf`, `/premio.png`, `/cigesp.png`, ícones).
    - Limpa caches de versões anteriores no `activate`.
    - Rotas de API (`/estado`, `/tv-estado`, `/operar`, `/arquivo/*`, `/amostra`, `/saude`) são **sempre `network-only`** no Service Worker — nunca servem JSON obsoleto fingindo conexão ativa.
    - Quando uma nova versão do build é detectada, exibe um aviso discreto com botão **"Atualizar aplicativo"** para recarregar de forma segura (evitando cache preso em ensaios).
    - Em HTTP por IP (onde navegadores não registram SW), o app degrada graciosamente: continua funcionando normalmente com `IndexedDB` enquanto a aba estiver aberta.
- **Snapshot + Fila persistente (`IndexedDB` `pec26-offline-db`):**
  - Store `snapshots`: salva o último `/estado` recebido para que, mesmo após **recarregar o PWA offline**, a recepção exiba a lista de participantes e permita busca manual, leitura de QR e matching por `tokenHash`.
  - Store `queue`: persiste apenas operações de **`chegada`** (QR ou manual), cada uma com `clientEventId` (UUID), `queuedAt`, `method`, `payload` (`token` ou `personId`), `matchedPerson` (nome/categoria resolvidos localmente se disponíveis) e `status` (`pending` | `syncing` | `duplicate` | `rejected`).
  - Operações de `chamada`, `reverter`, `importar` e `importar_indicados` permanecem **somente online**.
- **Estados explícitos na UI:**
  1. **Não presente:** botão `＋ Credenciar`.
  2. **Salvo no aparelho · aguardando base:** badge âmbar/tracejado no card e barra/gaveta de fila na recepção indicando *"Salvo neste aparelho às HH:MM · pendente de confirmação na base"*, contador de pendências e botão **"Sincronizar agora"**.
  3. **Presença confirmada na base:** `✓ Presente · HH:MM` com posto e operador confirmados pelo servidor.
  4. **Duplicado / Rejeitado ao sincronizar:** itens retornados como `duplicate: true` ou `400` ficam destacados no painel da fila para ciência e descarte do operador, sem travar a drenagem FIFO dos itens seguintes.
- **Drenagem automática:** dispara ao evento `window.online`, quando `/estado` volta a responder, ou por clique manual, 1 item por vez em ordem cronológica (FIFO).

### 5.7 Validação do Teste de Interface no Windows (`pdftoppm` + fallback)
`tests/interface.test.ts` executa o fluxo ponta a ponta no Edge/Chrome via Playwright:
1. Importação de `.xlsx` de **Autoridades** e de **Indicados** separadamente.
2. Download de PDF real → renderização em PNG (usando `pdftoppm` se presente no `PATH`, ou fallback via `pdfjs-dist` dentro de uma página auxiliar do Playwright) → leitura pela câmera simulada e por upload de imagem em dois postos.
3. Alerta exclusivo de Autoridade no Cerimonial, ausência de alerta para Indicado, duplicidade, reversão e TV (`/tv-estado` / `#tv`) sem nomes.
4. Simulação offline (`context.setOffline(true)`): recarregamento da página do PWA offline, leitura/credenciamento salvo como **"Salvo no aparelho · aguardando base"**, reconexão (`setOffline(false)`) e confirmação idempotente na base SQLite (incluindo alerta de autoridade atrasada no Cerimonial).

---

## 6. O Que Fica a Cargo do Implementador (Builder)

- Organização interna dos componentes React, hooks e divisão de arquivos CSS (respeitando a identidade visual atual e responsividade em `360px`, `390px` e `1024px+`).
- Ferramenta de compilação do servidor TypeScript (`tsc` emitindo para `dist/server/` ou `esbuild`/`tsup`), priorizando startup rápido e zero dependências frágeis no Windows.
- Detalhes de implementação do wrapper `IndexedDB` e do cálculo SHA-256 fallback (quando `crypto.subtle` não estiver disponível em HTTP por IP).
- Estratégia exata de geração de hash de build para versionamento do Service Worker no Vite.
