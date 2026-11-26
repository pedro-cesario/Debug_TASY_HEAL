# Especificação Técnica do Backend — `Debug_TASY` (Tasy HML Deep Debugger & Causal Analyzer)

> **Objetivo:** Fornecer o motor de backend completo de um **Debugger Profundo Genérico para o Philips Tasy HML** que capture **tudo** o que ocorre em uma ação, tela, relatório, rotina ou cálculo do Tasy — requisições ao `TasyAppServer`, parâmetros resolvidos, regras avaliadas, procedures/packages/functions/triggers/views acionadas, SQLs com *bind variables* e planos de execução — e **explique causalmente o que foi aplicado ali para chegar naquele resultado**.

---

## 1. Contexto Verificado do Ambiente Alvo

As definições abaixo refletem o que existe e foi validado no ambiente `matrix` / `tasyhml`:

1. **Conexão Oracle Tasy (padrão de `/home/matrix/Conecta_Heal_1.1/backend/database.js`):**
   - O banco Oracle do Tasy exige **Modo Thick** via Oracle Instant Client 19c devido ao verificador de senha legado (10G password verifier; modo Thin falha com `NJS-116`).
   - Binários Instant Client 19c disponíveis localmente no servidor em:
     - `/home/matrix/Conecta_Heal_1.1/instantclient-files` (contém `libclntsh.so.19.1`)
     - `/opt/api/TasyNative-Manager/instantclient-files` (contém `libclntsh.so.19.1`)
   - Parâmetros típicos de conexão (via `.env` — **nunca** commitar ou fixar senha em código):
     - `DB_HOST=192.168.1.21` (ou `srv-tasy-db.heal.local`)
     - `DB_PORT=1521`
     - `DB_SERVICE=tasyhml` *(atenção: `.env.example` do Conecta Heal usa `tasy` para produção; para homologação usar `tasyhml`)*
     - `DB_USER=tasy` (ou usuário dedicado de debug/leitura com privilégios no dicionário Oracle)
     - `DB_PASSWORD=<definido no .env local>`

2. **Servidor de Aplicação Tasy (`http://tasyhml.heal.local`):**
   - Frontend HTML5 (AngularJS) servido na raiz `/` com `window.BACKEND_URL="/TasyAppServer"` (via `/configuration.js`).
   - Versão observada em `/TasyAppServer/resources/public/system/info`: **`5.03.1842.265`** (`2026-09-17`).
   - Clients disponíveis em `/TasyAppServer/resources/public/system/clients`: `["WTASY"]`.
   - SSO settings em `/TasyAppServer/resources/public/security/SSO/settings`: `{"samlEnabled":false,"oidcEnabled":false}`.
   - Startup parameters em `/TasyAppServer/resources/public/startup-parameters`: `{"APP_MANAGER":"ENABLED","TASY_AGENT":"ENABLED"}`.
   - Endpoints reais mapeados a partir do cliente HTML5 (`/scripts/index.js`) que o Proxy/Runner deve interceptar e/ou invocar:
     - Autenticação OAuth Tasy: `POST /TasyAppServer/resources/public/security/oauth`
     - Sessão / Usuário logado: `GET /TasyAppServer/resources/user/data`, `POST /TasyAppServer/resources/service/Wheb/getLoggedUser`, `POST /TasyAppServer/resources/user/profile`, `POST /TasyAppServer/resources/user/logoff`
     - Ativação/Fechamento de Funções: `POST /TasyAppServer/resources/service/WebNative/activateFunction`, `POST /TasyAppServer/resources/service/WebNative/closeFunction`
     - **Trace nativo Tasy:** `POST /TasyAppServer/resources/service/WebNative/setTraceActive` (payload `[{"tipo":"Boolean","valor":true|false}]`)
     - **Parâmetros & Contexto:** `POST /TasyAppServer/resources/service/WParameter/getParameterNames`, `POST /TasyAppServer/resources/service/WContextMenu/obtainProcedureParameters`, `POST /TasyAppServer/resources/service/WContextMenu/obtainExternalAccessParameters`
     - **Cálculos & Regras / Metadados:** `POST /TasyAppServer/resources/service/CalculationProvider/calculationExecute`, `POST /TasyAppServer/resources/service/CorSis_FK/getMetadata`, `POST /TasyAppServer/resources/service/CorSis_FK/getChildValues`, `POST /TasyAppServer/resources/service/CorSis_FK/performAction`, `GET /TasyAppServer/resources/schematic/list-endpoints`, `GET /TasyAppServer/resources/schematic/features`, `GET /TasyAppServer/resources/schematic/endpoint-details/...`, `GET /TasyAppServer/resources/schematic/tables/...`
     - **Long-Running Jobs (`202 Accepted`):** `POST /TasyAppServer/resources/service/LongRunningServidor/getData`
     - **Stream de Eventos / Objetos Inválidos:** `/TasyAppServer/dataeventsource` (SSE), `GET /TasyAppServer/resources/tasy/objects/invalid`
     - **Chamadas genéricas de serviço Tasy:** `POST /TasyAppServer/resources/service/<Servico>/<Metodo>`

---

## 2. Stack Tecnológica Recomendada

Para manter total alinhamento arquitetural com `/home/matrix/Conecta_Heal_1.1/`:

- **Runtime:** Node.js v20+ (TypeScript ou JavaScript modular ESM/CommonJS; recomendado **TypeScript** para tipagem estrita dos grafos causais e contratos da API).
- **Framework HTTP:** Express.js (ou Fastify) + `ws` (WebSockets para timeline ao vivo) + `http-proxy-middleware` / `undici` (para Proxy HTTP transparente ao `TasyAppServer`).
- **Driver Oracle:** `oracledb` (`>= 6.x`) inicializado **obrigatoriamente em modo Thick** (`oracledb.initOracleClient({ libDir })`).
- **Persistência Local de Auditoria/Traces:** SQLite (`better-sqlite3` ou `sqlite3`) para armazenar sessões capturadas, snapshots de catálogo descoberto, traces causais, favoritos e comparações A/B offline sem onerar o banco HML.
- **Parser/Análise Auxiliar:**
  - Analisador léxico/estrutural de PL/SQL customizado (regex/tokenizador robusto para `PROCEDURE`, `FUNCTION`, `PACKAGE BODY`, `CURSOR`, `IF/ELSIF/ELSE/CASE`, `SELECT/INSERT/UPDATE/DELETE/MERGE`, `EXECUTE IMMEDIATE`, chamadas `OBTER_*` / `PARAMETRO` / `REGRA`).
  - `archiver` para exportação de bundles `.zip` (JSON + Markdown de auditoria + fontes PL/SQL envolvidas).

---

## 3. Princípios Críticos de Segurança e Isolamento no Oracle HML

1. **Identificação Explícita da Sessão do Debugger:**
   - Toda conexão do pool do `Debug_TASY` deve configurar:
     ```sql
     BEGIN
       DBMS_APPLICATION_INFO.SET_MODULE('DEBUG_TASY_HML', :action_name);
       DBMS_APPLICATION_INFO.SET_CLIENT_INFO(:debugger_session_id);
     END;
     ```
   - O coletor de `V$SESSION` e `V$SQL` deve **excluir automaticamente** qualquer sessão onde `MODULE = 'DEBUG_TASY_HML'` para não gerar auto-observação recursiva.
2. **Modo Read-Only por Padrão (`SAFE_READ_ONLY = true`):**
   - Nenhuma rotina do debugger pode executar `INSERT`, `UPDATE`, `DELETE`, `DDL` ou `COMMIT` no Oracle HML durante análises e explicações.
   - Qualquer funcionalidade de **"Simulação / What-If Replay"** (ex.: testar uma `FUNCTION` ou `SELECT` de relatório) só pode rodar:
     - Em conexão dedicada **fora do pool principal**, com `autoCommit = false`;
     - Com bloqueio estático prévio se a procedure contiver `COMMIT`, `ROLLBACK`, `PRAGMA AUTONOMOUS_TRANSACTION`, `TRUNCATE` ou `EXEC_SQL_DINAMICO` (a menos que o usuário confirme explicitamente `allowSideEffectsInHml: true` em ambiente HML);
     - Com `await conn.rollback()` garantido em bloco `finally`.
3. **Capability Probe na Inicialização:**
   - Ao subir, o backend testa quais visões privilegiadas o `DB_USER` consegue consultar, gravando uma matriz de capacidades sem quebrar a aplicação caso alguma `V$*` seja restrita:
     - `ALL_TABLES`, `ALL_TAB_COLUMNS`, `ALL_VIEWS`, `ALL_OBJECTS`, `ALL_SOURCE`, `ALL_DEPENDENCIES`, `ALL_ARGUMENTS`, `ALL_TRIGGERS`, `ALL_CONSTRAINTS`, `ALL_CONS_COLUMNS`
     - `V$SESSION`, `V$SQL`, `V$SQLAREA`, `V$SQL_BIND_CAPTURE`, `V$SQL_PLAN`, `V$OPEN_CURSOR`, `V$ACTIVE_SESSION_HISTORY`, `V$LOCKED_OBJECT`
     - `DBMS_MONITOR` / `DBMS_HPROF` / `EXPLAIN PLAN FOR`
4. **Sanitização e Proteção de Credenciais:**
   - Senhas de Oracle e de `TasyAppServer` nunca são logadas nem retornadas em APIs ou exports (mascarar tokens/senhas em headers capturados pelo Proxy, exceto em memória local de sessão com redação configurável).

---

## 4. Arquitetura Modular do Backend

```text
backend/
├── src/
│   ├── config/
│   │   ├── env.ts                  # Validação Zod das vars de ambiente + paths InstantClient
│   │   └── oraclePool.ts           # oracledb Thick Mode + capabilityProbe + tag DEBUG_TASY_HML
│   ├── storage/
│   │   ├── sqlite.ts               # Schema SQLite local (traces, catalog_cache, sessions, diffs)
│   │   └── repositories/           # traceRepo, catalogRepo, ruleSnapshotRepo
│   ├── discovery/
│   │   ├── catalogDiscovery.ts     # Varredura dinâmica de ALL_TABLES/ALL_VIEWS/ALL_OBJECTS (TASY)
│   │   └── tasyClassifier.ts       # Classifica tabelas: REGRA, PARAMETRO, FUNCAO, LOG, GTT, DADOS
│   ├── proxy/
│   │   ├── tasyAuthClient.ts       # Login OAuth TasyAppServer, cookie jar, xsrf-token -> crsfToken
│   │   ├── tasyProxyServer.ts      # Proxy HTTP transparente p/ TasyAppServer + captura payload/resp
│   │   └── tasyTraceToggle.ts      # Invoca WebNative/setTraceActive e gerencia LongRunning 202
│   ├── oracleTracer/
│   │   ├── sessionMonitor.ts       # Polling/snapshot V$SESSION + filtros usuário/máquina/SID
│   │   ├── sqlCollector.ts         # Coleta V$SQL, V$SQL_BIND_CAPTURE, V$OPEN_CURSOR, V$SQL_PLAN
│   │   ├── correlationEngine.ts    # Correlaciona Request HTTP TasyAppServer <-> SQLs Oracle por janela/args
│   │   └── explainRunner.ts        # EXPLAIN PLAN FOR / leitura segura de V$SQL_PLAN
│   ├── analyzers/
│   │   ├── plsqlAnalyzer.ts        # Grafo recursivo ALL_DEPENDENCIES + parser estrutural ALL_SOURCE
│   │   ├── triggerViewAnalyzer.ts  # Triggers (ALL_TRIGGERS) e expansão recursiva de Views (ALL_VIEWS)
│   │   ├── parameterResolver.ts    # Resolução hierárquica de parâmetros (Global > Estab > Perfil > User)
│   │   ├── ruleEvaluator.ts        # Busca dinâmica REGRA_* + match/no-match critério a critério
│   │   └── gttDetector.ts          # Detecta GTTs (TEMPORARY='Y') e dependência de sessão/NM_USUARIO
│   ├── explainer/
│   │   ├── causalGraphBuilder.ts   # Consolida tudo no CausalTrace (grafo + narrativa passo a passo)
│   │   ├── diffEngine.ts           # Comparação causal A vs B (parâmetros, regras, binds, SQL, resultado)
│   │   └── exportService.ts        # Gera Markdown técnico de auditoria, JSON e bundle .zip
│   ├── api/
│   │   ├── routes/
│   │   │   ├── healthRoutes.ts
│   │   │   ├── catalogRoutes.ts
│   │   │   ├── proxyRoutes.ts
│   │   │   ├── captureRoutes.ts
│   │   │   ├── inspectRoutes.ts
│   │   │   ├── explainRoutes.ts
│   │   │   └── exportRoutes.ts
│   │   └── wsServer.ts             # Stream em tempo real (timeline HTTP + SQL + alertas)
│   └── server.ts
└── package.json
```

---

## 5. Detalhamento dos 5 Motores Core

### 5.1. Motor 1 — Descoberta Dinâmica de Catálogo (`catalogDiscovery.ts`)
Como o debugger é **genérico para qualquer módulo do Tasy**, não deve depender apenas de nomes fixos de tabelas. Na inicialização (e com cache em SQLite + botão de refresh):

1. Consultar `ALL_TABLES` e `ALL_VIEWS` onde `OWNER = UPPER(:schema)` (padrão `TASY`):
   - Identificar `TEMPORARY = 'Y'` e `DURATION` (`SYS$SESSION` vs `SYS$TRANSACTION`) para sinalizar **Global Temporary Tables** (ex.: `W_CTB_RAZAO`, tabelas `W_*`).
2. Consultar `ALL_TAB_COLUMNS` para mapear colunas-chave de contexto existentes em cada tabela:
   - Chaves comuns Tasy: `CD_FUNCAO`, `NR_SEQUENCIA`, `NR_SEQ_*`, `CD_ESTABELECIMENTO`, `CD_EMPRESA`, `CD_PERFIL`, `NM_USUARIO`, `CD_CONVENIO`, `CD_CATEGORIA`, `CD_SETOR_ATENDIMENTO`, `NR_ATENDIMENTO`, `CD_PESSOA_FISICA`, `IE_SITUACAO`, `DT_INICIO_VIGENCIA`, `DT_FIM_VIGENCIA`, `NR_ORDEM`, `NR_PRIORIDADE`.
3. Classificar objetos automaticamente em categorias pesquisáveis:
   - `RULE_TABLE`: `TABLE_NAME` contém `REGRA`, `CRITERIO`, `EXCECAO`, `CONSISTENCIA`, `BLOQUEIO`, `VALIDACAO`, `RESTRICAO`, `CONDICAO`
   - `PARAM_TABLE`: `TABLE_NAME` contém `PARAMETR`, `CONFIG`, `PREFERENCIA`
   - `FUNCTION_META`: `TABLE_NAME` contém `FUNCAO`, `RELATORIO`, `BOTAO`, `ATRIBUTO`, `LOCALIZADOR`, `DICIONARIO`, `TABELA`, `SCHEMATIC`
   - `LOG_AUDIT`: `TABLE_NAME` contém `LOG`, `AUDIT`, `ERRO`, `HISTORICO`, `TRACE`
   - `GTT_TEMP`: `TEMPORARY = 'Y'` ou prefixo `W_` com comportamento temporário
4. Indexar também assinaturas em `ALL_ARGUMENTS` e `ALL_OBJECTS` (`PROCEDURE`, `FUNCTION`, `PACKAGE`, `PACKAGE BODY`, `TRIGGER`, `VIEW`, `STATUS = 'INVALID'`).

---

### 5.2. Motor 2 — Proxy & Interceptador do `TasyAppServer` (`proxy/`)

Permite capturar exatamente o que o navegador envia ao usar o Tasy HML, **ou** executar chamadas controladas direto pela interface do debugger.

#### Fluxo de Autenticação no `TasyAppServer` (`tasyAuthClient.ts`)
Baseado no fluxo observado no código-fonte de `http://tasyhml.heal.local/scripts/index.js`:
1. `POST http://tasyhml.heal.local/TasyAppServer/resources/public/security/oauth`
   ```json
   {
     "username": "<usuario_tasy>",
     "password": "<senha_tasy>",
     "computerName": "DEBUG_TASY_HML",
     "osUsername": "debug_tasy",
     "scope": "WTASY",
     "timezone": "America/Sao_Paulo",
     "ipMachine": "127.0.0.1",
     "sessionUnlock": false
   }
   ```
   - Guardar cookies retornados (`JSESSIONID`, `TASYAPPSERVER`).
   - Capturar header de resposta `xsrf-token` (se presente) e reenviá-lo nas requisições subsequentes no header **`crsfToken`** (grafia exata usada pelo `WHttpInterceptor` do Tasy).
   - Se a resposta retornar token OAuth (`accessToken`), enviar `Authorization: Bearer <accessToken>`.
2. Validar sessão com `GET /TasyAppServer/resources/user/data` (capturando `idSessao`, `nmUsuario`, `cdPerfil`, `cdEstabelecimento`, `cdEmpresa`).
3. Suporte a troca de perfil/estabelecimento via `POST /TasyAppServer/resources/user/profile` e `POST /TasyAppServer/resources/user/updateEstablishment`.
4. Suporte a ativar/desativar trace nativo da sessão Tasy:
   `POST /TasyAppServer/resources/service/WebNative/setTraceActive` com body `[{"tipo":"Boolean","valor":true}]`.

#### Proxy Reverso & Interceptador (`tasyProxyServer.ts`)
- Expõe rota `/tasy-proxy/*` apontando para `http://tasyhml.heal.local/*` (ou porta separada dedicada de proxy reverso para o usuário abrir o próprio Tasy HML pelo navegador apontando para `http://localhost:<proxy_port>/`!).
- Reescreve `Location`, cookies (`Path=/`) e URLs absolutas caso necessário para manter a sessão fluindo pelo proxy sem CORS/quebras.
- Para **cada requisição** cujo path inclua `/TasyAppServer/resources/`:
  - Captura `requestId` (UUID), `timestampStart`, `timestampEnd`, `durationMs`, `method`, `url`, headers relevantes (`Active-Feature-Code`, `Feature-Code`, `Feature-Route`, `Tenant-Id`), `requestBody` (parseando o formato padrão Tasy `[{tipo, valor}]` e payloads JSON), `statusCode`, `responseBody` (limitado/truncado de forma configurável se binário/PDF, preservando JSON completo).
  - Se retornar **`202 Accepted`**, acompanha o polling de `LongRunningServidor/getData` agrupando as chamadas filhas sob o mesmo `requestId` pai!
  - Se retornar erro com `error.tipoErro === "BUSINESS_RULE"`, marca automaticamente como **Bloqueio por Regra de Negócio** e extrai `message`, `detail` e códigos de mensagem.
  - Emite evento em tempo real no WebSocket `/ws/live-trace`.

---

### 5.3. Motor 3 — Rastreamento Oracle & Correlacionador (`oracleTracer/`)

#### Coleta de Sessões e SQLs (`sessionMonitor.ts` & `sqlCollector.ts`)
1. Listar sessões ativas em `V$SESSION` (excluindo `MODULE = 'DEBUG_TASY_HML'` e processos `BACKGROUND`):
   - Campos: `SID`, `SERIAL#`, `USERNAME`, `OSUSER`, `MACHINE`, `PROGRAM`, `MODULE`, `ACTION`, `CLIENT_IDENTIFIER`, `STATUS`, `SQL_ID`, `PREV_SQL_ID`, `EVENT`, `LOGON_TIME`, `LAST_CALL_ET`.
   - Permite selecionar **1 ou mais sessões** (ex.: sessões originadas pelo `TasyAppServer` / Tomcat ou pelo cliente Delphi/Tasy).
2. Capturar deltas contínuos (intervalo configurável, ex.: 250ms–1000ms enquanto gravação ativa) de:
   - `V$SESSION` (`SQL_ID`, `PREV_SQL_ID`, `PLSQL_ENTRY_OBJECT_ID`, `PLSQL_ENTRY_SUBPROGRAM_ID`, `PLSQL_OBJECT_ID`, `PLSQL_SUBPROGRAM_ID` — **essencial!** Oracle preenche `PLSQL_ENTRY_OBJECT_ID` e `PLSQL_OBJECT_ID` com o objeto PL/SQL exato sendo executado naquela sessão, mapeado via `ALL_PROCEDURES` / `ALL_OBJECTS`!).
   - `V$OPEN_CURSOR` da(s) sessão(ões) alvo cruzando com `V$SQL` (`SQL_ID`, `CHILD_NUMBER`, `SQL_FULLTEXT`, `EXECUTIONS`, `ELAPSED_TIME`, `CPU_TIME`, `BUFFER_GETS`, `ROWS_PROCESSED`, `LAST_ACTIVE_TIME`, `PARSING_SCHEMA_NAME`).
   - `V$SQL_BIND_CAPTURE` (`NAME`, `POSITION`, `DATATYPE_STRING`, `VALUE_STRING`, `LAST_CAPTURED`) para reconstruir o SQL com **binds visíveis** (`SQL_WITH_BINDS`).
   - `V$SQL_PLAN` para mostrar *full table scans*, *index range scans*, filtros (`FILTER_PREDICATES`, `ACCESS_PREDICATES`) e custo.
3. **Trace Opcional via `DBMS_MONITOR` (quando `capabilityProbe.dbmsMonitor === true`):**
   - Endpoint explícito para ativar `DBMS_MONITOR.SESSION_TRACE_ENABLE(session_id => :sid, serial_num => :serial, waits => TRUE, binds => TRUE)` em HML caso o usuário queira trace 100% determinístico de todos os SQLs recursivos daquela sessão Oracle (e desligar automaticamente ao parar captura ou via timeout de segurança).

#### Motor de Correlação HTTP ↔ Oracle (`correlationEngine.ts`)
Para cada `HttpCapturedEvent` do `TasyAppServer`:
1. Janela temporal: `[httpStart - 150ms, httpEnd + 300ms]`.
2. Score de correlação (`0..100`) combinando:
   - Sobreposição exata de janela temporal com `LAST_ACTIVE_TIME` / delta de `EXECUTIONS` em `V$SQL`;
   - Presença de identificadores do payload HTTP (ex.: `Active-Feature-Code`, nome do serviço `CorSis_*`, procedure obtida via `WContextMenu`, chaves como `NR_ATENDIMENTO` / `CD_PESSOA_FISICA` / `NM_USUARIO`) nos textos SQL, `PLSQL_ENTRY_OBJECT_ID` ou `V$SQL_BIND_CAPTURE`;
   - Presença de objetos PL/SQL referenciados na função `cd_funcao` dentro das tabelas/procedures tocadas pelo SQL.

---

### 5.4. Motor 4 — Analisador Estático PL/SQL, Parâmetros e Regras (`analyzers/`)

Este módulo responde ao cerne da pergunta: **"o que existe e o que se aplica aqui?"**

#### A. Analisador Recursivo de Dependências & PL/SQL (`plsqlAnalyzer.ts` + `triggerViewAnalyzer.ts`)
Dado qualquer alvo (`PROCEDURE`, `FUNCTION`, `PACKAGE`, `VIEW`, `TRIGGER`, `RELATORIO`, `CD_FUNCAO` ou conjunto de `SQL_ID`s):
1. **Grafo de Dependências (`ALL_DEPENDENCIES`):**
   - Caminha recursivamente (`CONNECT BY NOCYCLE` em memória ou query controlada com profundidade máxima, ex.: `maxDepth = 5`) para mapear:
     - `Objeto Pai` → `Procedures/Functions/Packages chamadas` → `Views lidas` → `Tabelas físicas tocadas` → `Triggers acopladas às tabelas` (`ALL_TRIGGERS` onde `STATUS = 'ENABLED'`).
2. **Análise Estrutural de Código Fonte (`ALL_SOURCE`):**
   - Extrai o código completo linha a linha e anota automaticamente:
     - **Assinatura & Parâmetros (`ALL_ARGUMENTS`):** `IN`, `OUT`, `IN OUT`, tipo, defaults.
     - **Ramos Condicionais (`IF / ELSIF / ELSE / CASE / DECODE`):** localiza linhas de decisão com suas expressões booleanas (ex.: `IF ie_centro_custo_p = 'S' AND c.ie_centro_custo = 'S' THEN`).
     - **Leitura de Parâmetros:** detecta chamadas a funções padrão Tasy de leitura de parâmetros (descobertas via `ALL_OBJECTS` por padrões como `*PARAMETRO*`, `*OBTER_VALOR*`, `WHEB_*`) e queries diretas em tabelas `*PARAMETR*`.
     - **Consulta a Tabelas de Regras:** destaca referências a qualquer tabela classificada como `RULE_TABLE`.
     - **Cursores e Queries Dinâmicas:** extrai blocos `CURSOR ... IS SELECT ...`, `OPEN ... FOR`, `EXECUTE IMMEDIATE`, `EXEC_SQL_DINAMICO`, `DBMS_SQL`.
     - **Alertas de Armadilhas Tasy (`gttDetector.ts`):**
       - Tabela temporária `SYS$SESSION` (GTT): alerta que os dados só existem na sessão Oracle específica e somem ao fechar conexão ou ao rodar `TRUNCATE` (como em `W_CTB_RAZAO` / `CTB_GERAR_RAZAO`).
       - Uso de `SYS_CONTEXT('USERENV', ...)` ou dependência estrita de `:nm_usuario_cor` / `NM_USUARIO`.
       - Objetos `INVALID` (`ALL_OBJECTS.STATUS = 'INVALID'`) na cadeia de dependência!

#### B. Resolvedor Hierárquico de Parâmetros (`parameterResolver.ts`)
No Tasy, parâmetros operam em múltiplas camadas (Sistema/Geral, Estabelecimento, Perfil, Usuário, Função).
1. **Descoberta Dinâmica:** usa as tabelas classificadas como `PARAM_TABLE` no `catalogDiscovery` + consultas aos endpoints `/resources/service/WParameter/getParameterNames` (quando `cd_funcao` informado e sessão Tasy ativa).
2. **Resolução com Precedência:**
   - Recebe contexto: `{ cdFuncao?, cdEstabelecimento?, cdEmpresa?, cdPerfil?, nmUsuario?, nrSequenciaParametro?, filtroTexto? }`.
   - Para cada parâmetro encontrado na função ou nas tabelas referenciadas pelo código PL/SQL analisado:
     - Coleta **todas as definições** em todos os níveis aplicáveis;
     - Calcula o **Valor Efetivo Aplicado** e a **Origem Vencedora** (ex.: `Perfil 12 = 'N'` sobrescreveu `Estabelecimento 1 = 'S'` e `Padrão Global = 'S'`), exibindo toda a pilha de sobrescrita (*Override Stack*) e a descrição funcional do parâmetro!

#### C. Avaliador de Regras Aplicadas (`ruleEvaluator.ts`)
1. **Descoberta de Regras Relacionadas:**
   - Identifica todas as tabelas classificadas como `RULE_TABLE` que:
     - Sejam referenciadas diretamente no grafo `ALL_DEPENDENCIES` / `ALL_SOURCE` / `V$SQL` do fluxo capturado, **OU**
     - Compartilhem colunas-chave com o contexto investigado (ex.: `CD_CONVENIO`, `CD_ESTABELECIMENTO`, `CD_SETOR_ATENDIMENTO`, `CD_PROCEDIMENTO`, `IE_TIPO_ATENDIMENTO`, `CD_FUNCAO`, `CD_PERFIL`, `CD_CONTA_CONTABIL`, etc.).
2. **Avaliação Critério a Critério (Match / No-Match):**
   - Carrega o registro-alvo (ex.: um `NR_ATENDIMENTO`, `NR_SEQ_CONTA`, `NR_LOTE_CONTABIL` ou DTO enviado ao `TasyAppServer`) em memória (read-only).
   - Para cada linha candidata na tabela de regra descoberta (ordenada por prioridade/sequência se houver coluna `NR_ORDEM`/`NR_SEQUENCIA`/`IE_PRIORIDADE`):
     - Avalia cada coluna configurada na regra contra o valor correspondente do registro/contexto:
       - Se a coluna da regra for `NULL` (curinga no padrão Tasy): marca `WILDCARD (Aceita qualquer valor)`.
       - Se houver vigência (`DT_INICIO_VIGENCIA` / `DT_FIM_VIGENCIA` / `IE_SITUACAO`): verifica se estava ativa na data de referência!
       - Se houver igualdade, faixa (`VL_MIN`/`VL_MAX`, `IDADE_MIN`/`IDADE_MAX`) ou lista (`OBTER_SE_CONTIDO`): marca **`MATCH ✅`** ou **`NO_MATCH ❌ (Esperado: X | Real: Y)`**.
     - Classifica cada regra como:
       - **`APPLIED` (Aplicada)** — todas as condições aplicáveis passaram e atingiu a precedência vencedora;
       - **`MATCHED_OVERRIDDEN` (Compatível, mas preterida por prioridade/ordem)**;
       - **`REJECTED` (Descartada)** — com a lista exata dos critérios que falharam;
       - **`INACTIVE_OR_EXPIRED` (Inativa ou fora da vigência)**.

---

### 5.5. Motor 5 — Construtor Causal & Comparador (`causalGraphBuilder.ts` + `diffEngine.ts`)

Consolida os dados dos Motores 1–4 em um objeto canônico **`CausalTrace`**:

```typescript
export interface CausalNode {
  id: string;
  type: 'HTTP_REQUEST' | 'FUNCTION' | 'PARAMETER' | 'RULE' | 'PROCEDURE' | 'TRIGGER' | 'VIEW' | 'SQL' | 'GTT' | 'DECISION_BRANCH' | 'RESULT' | 'WARNING';
  label: string;
  subtitle?: string;
  status: 'APPLIED' | 'REJECTED' | 'OVERRIDDEN' | 'EXECUTED' | 'ERROR' | 'WARNING';
  sourceRef?: { owner: string; objectName: string; objectType: string; lineStart?: number; lineEnd?: number };
  timing?: { startMs: number; durationMs: number };
  details: Record<string, unknown>;
}

export interface CausalEdge {
  from: string;
  to: string;
  relation: 'TRIGGERS' | 'READS_PARAM' | 'EVALUATES_RULE' | 'CALLS' | 'EXECUTES_SQL' | 'POPULATES_GTT' | 'PRODUCED' | 'BLOCKED_BY';
  label?: string;
}

export interface CausalStep {
  order: number;
  nodeId: string;
  title: string;
  explanation: string; // Ex.: "Parâmetro 185 (cd_funcao 6001) = 'S' no nível Perfil 42 (sobrescreveu Global 'N')"
  evidence: Record<string, unknown>;
}

export interface CausalTrace {
  traceId: string;
  createdAt: string;
  mode: 'LIVE_CAPTURE' | 'ORACLE_SESSION' | 'STATIC_AND_CONTEXT' | 'REPLAY';
  context: Record<string, unknown>;
  summary: {
    outcomeType: 'SUCCESS' | 'BUSINESS_RULE_BLOCK' | 'EMPTY_RESULT' | 'ERROR' | 'STATIC_MAP';
    headline: string;
    totalHttpCalls: number;
    totalSqlStatements: number;
    totalProcedures: number;
    totalParametersEvaluated: number;
    totalRulesEvaluated: number;
    appliedRulesCount: number;
    warnings: string[];
  };
  nodes: CausalNode[];
  edges: CausalEdge[];
  steps: CausalStep[];
  parameters: ParameterResolution[];
  rules: RuleEvaluation[];
  sqlStatements: CapturedSqlStatement[];
  httpEvents: CapturedHttpEvent[];
  plsqlObjects: AnalyzedPlsqlObject[];
}
```

#### Comparador A vs B (`diffEngine.ts`)
Recebe `traceIdA` e `traceIdB` (ou dois contextos de registro/usuário sobre a mesma função/regra) e retorna:
- `parameterDiffs`: parâmetros onde o valor efetivo ou o nível vencedor diferiu;
- `ruleDiffs`: regras que aplicaram em A e foram rejeitadas em B (mostrando qual critério mudou);
- `sqlDiffs`: SQLs executados apenas em A ou B, e diferenças nos valores de *binds* e `ROWS_PROCESSED`;
- `branchDiffs`: desvios diferentes no código PL/SQL ou divergência no resultado final.

---

## 6. Contratos Completos da API REST & WebSocket

Base URL padrão: `http://localhost:4010/api` (configurável via `PORT`).

### 6.1. Saúde, Configuração e Capacidades
- `GET /api/health`
  - Retorna status do pool Oracle (`thickMode`, `connectString` mascarado, latência), SQLite local, conectividade HTTP com `http://tasyhml.heal.local/TasyAppServer/resources/public/system/info` e versão detectada.
- `GET /api/capabilities`
  - Retorna a matriz do `CapabilityProbe` (quais views `ALL_*`, `V$*` e pacotes `DBMS_*` estão acessíveis ao usuário Oracle atual).
- `GET /api/catalog/summary` & `POST /api/catalog/refresh`
  - Retorna contagens e listagens filtráveis das tabelas/objetos descobertos por categoria (`RULE_TABLE`, `PARAM_TABLE`, `FUNCTION_META`, `LOG_AUDIT`, `GTT_TEMP`, `INVALID_OBJECTS`).
- `GET /api/catalog/search?q=&type=&owner=TASY&limit=50`
  - Busca rápida em objetos, colunas, tabelas e textos de código fonte (`ALL_SOURCE`).

### 6.2. Sessão `TasyAppServer` & Proxy Transparente
- `POST /api/tasy/auth/login`
  - Body: `{ username, password, scope?: "WTASY" }` (usa `TASY_USER`/`TASY_PASSWORD` do `.env` somente se explicitamente solicitado para ambiente local de dev, ou credenciais enviadas na UI).
  - Retorna `{ sessionId, user, crsfActive, cookiesActive, traceActive }`.
- `POST /api/tasy/auth/logout`
- `POST /api/tasy/trace/toggle`
  - Body: `{ active: boolean }` -> chama `WebNative/setTraceActive`.
- `POST /api/tasy/execute`
  - Executa manualmente qualquer endpoint de serviço do `TasyAppServer` (ex.: `/resources/service/WParameter/getParameterNames`, `/resources/service/WContextMenu/obtainProcedureParameters`, `/resources/service/CalculationProvider/calculationExecute` ou qualquer `/resources/service/<Classe>/<Metodo>`) já gravando a requisição no `CaptureSession` ativo!
- **Proxy Transparente:** `/tasy-proxy/*` (encaminha para `http://tasyhml.heal.local/*`, gravando automaticamente todas as chamadas `/TasyAppServer/resources/*`).

### 6.3. Captura ao Vivo (Proxy + Oracle Session)
- `GET /api/oracle/sessions?filter=`
  - Lista sessões ativas em `V$SESSION` (excluindo o próprio debugger).
- `POST /api/capture/start`
  - Body: `{ title, enableProxyCapture: boolean, enableTasyNativeTrace: boolean, oracleTargets: { sid?: number, serial?: number, username?: string, machine?: string, module?: string }[], enableDbmsMonitor?: boolean, pollingIntervalMs?: number }`
  - Retorna `{ captureId, status: "RECORDING", startedAt }`.
- `POST /api/capture/:captureId/stop`
  - Encerra gravação, desativa `DBMS_MONITOR` / `setTraceActive` se foram ligados por esta captura, roda `correlationEngine` + `causalGraphBuilder` e retorna o resumo da captura.
- `GET /api/capture/list` & `GET /api/capture/:captureId`
  - Lista sessões salvas no SQLite e retorna timeline completa (HTTP + Oracle SQL + Binds + Correlações).
- **WebSocket:** `ws://localhost:4010/ws/live-trace?captureId=<id>`
  - Envia mensagens em tempo real:
    - `{ type: "HTTP_EVENT", payload: ... }`
    - `{ type: "SQL_EVENT", payload: ... }`
    - `{ type: "PLSQL_FRAME", payload: ... }`
    - `{ type: "CORRELATION_MATCH", payload: ... }`
    - `{ type: "WARNING", payload: ... }`

### 6.4. Inspetor Profundo Estático & Dinâmico
- `GET /api/inspect/object/:owner/:name?type=&maxDepth=4`
  - Retorna código-fonte (`ALL_SOURCE`), assinatura (`ALL_ARGUMENTS`), grafo de dependências (`ALL_DEPENDENCIES`), triggers das tabelas tocadas (`ALL_TRIGGERS`), expansão de views (`ALL_VIEWS`), análise estrutural (branches, parâmetros lidos, regras consultadas, GTTs, `EXEC_SQL_DINAMICO`, objetos inválidos).
- `GET /api/inspect/search-source?pattern=&objectType=&owner=TASY&limit=100`
  - Busca regex/texto dentro de `ALL_SOURCE` retornando objeto, linha exata e snippet de contexto.
- `GET /api/inspect/sql/:sqlId?childNumber=0`
  - Retorna `SQL_FULLTEXT`, `V$SQL_BIND_CAPTURE`, métricas de execução (`ELAPSED_TIME`, `BUFFER_GETS`, `ROWS_PROCESSED`) e `V$SQL_PLAN` (ou `EXPLAIN PLAN` seguro).
- `POST /api/parameters/resolve`
  - Body: `{ cdFuncao?, nrSeqParametro?, filtro?, context: { cdEstabelecimento?, cdEmpresa?, cdPerfil?, nmUsuario? }, sourceTables?: string[] }`
  - Resolve todos os parâmetros aplicáveis com pilha de sobrescrita (*Global → Estab → Perfil → Usuário*).
- `POST /api/rules/evaluate`
  - Body: `{ ruleTables?: string[], targetRecord?: Record<string, unknown>, context: { cdFuncao?, cdConvenio?, cdEstabelecimento?, cdSetorAtendimento?, nrAtendimento?, nrLoteContabil?, dtReferencia?, ... }, plsqlObjects?: string[] }`
  - Descobre regras candidatas e devolve avaliação critério a critério (`APPLIED`, `MATCHED_OVERRIDDEN`, `REJECTED`, `INACTIVE_OR_EXPIRED`).

### 6.5. Explicação Causal, Replay Seguro, Diff e Exportação
- `POST /api/explain/build`
  - Body: `{ captureId?, httpEventId?, sqlId?, cdFuncao?, objectName?, context?: Record<string, unknown>, targetRecord?: Record<string, unknown> }`
  - Executa o pipeline completo e retorna o `CausalTrace` consolidado e persistido.
- `GET /api/explain/:traceId`
- `POST /api/compare`
  - Body: `{ traceIdA, traceIdB }` (ou `{ traceIdA, contextB }`) -> retorna o `CausalDiff` completo.
- `POST /api/replay/select-preview`
  - Permite executar **apenas consultas `SELECT` read-only** (validação estrita de AST/prefixo bloqueando DML/DDL e múltiplas instruções, com `ROWNUM <= 200` / `FETCH FIRST 200 ROWS ONLY` e timeout de 5s) para testar binds alternativos e verificar resultado + plano.
- `GET /api/export/:traceId?format=md|json|zip`
  - Exporta relatório completo de auditoria técnica em Markdown, JSON bruto ou ZIP com fontes PL/SQL anexadas.

---

## 7. Guia de Verificação e Testes Automatizados do Backend

1. **Testes Unitários (sem depender do Oracle vivo):**
   - `plsqlAnalyzer.test.ts`: validar extração de cursores, `IF/ELSIF`, `EXECUTE IMMEDIATE`, leitura de parâmetros e detecção de GTT/truncate sobre fixtures reais (ex.: padrão de `CTB_GERAR_RAZAO` / `W_CTB_RAZAO`).
   - `ruleEvaluator.test.ts`: validar lógica de wildcard (`NULL`), precedência/ordem, vigência de datas e geração de motivos de rejeição.
   - `correlationEngine.test.ts`: validar pareamento temporal HTTP ↔ SQL e pontuação por binds/feature code.
   - `diffEngine.test.ts`: validar diff causal A vs B.
2. **Smoke Test de Integração (`GET /api/health` e `GET /api/capabilities`):**
   - Validar inicialização em modo **Thick** (`thickMode: true`), resposta do `TasyAppServer` (`5.03.1842.265`) e varredura inicial do `catalogDiscovery` sem erros.
3. **Validação de Segurança:**
   - Garantir que `replay/select-preview` rejeita `INSERT/UPDATE/DELETE/DROP/TRUNCATE/BEGIN/EXEC` com HTTP `400`, e que todas as queries do debugger possuem `MODULE = 'DEBUG_TASY_HML'` e são excluídas do `sessionMonitor`.
