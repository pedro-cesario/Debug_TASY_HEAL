# Especificação Técnica do Frontend — `Debug_TASY` (Workbench de Observabilidade e Análise Causal do Tasy HML)

> **Objetivo:** Definir a interface completa (SPA) do **Debugger Profundo do Tasy HML**, conectada ao backend descrito em `BACKEND.md`, permitindo ao usuário **capturar em tempo real**, **navegar pelo código e regras do Tasy**, **comparar cenários A vs B** e visualizar com clareza **o que se aplica ali para chegar naquele resultado**.

---

## 1. Stack Tecnológica e Arquitetura de UI

- **Framework:** React 18+ com **TypeScript** e **Vite**.
- **Estilização:** **Tailwind CSS** + Design System próprio em **Dark Mode Técnico (Observability IDE)** com alternância opcional para Light Mode.
  - Paleta sugerida: Fundo `#0B101B` / `#111827`, Superfícies `#161F30`, Bordas `#263248`, Texto `#E5E7EB` / `#9CA3AF`.
  - Semântica fixa para explicabilidade causal:
    - `APPLIED / MATCH`: Verde (`#10B981`)
    - `REJECTED / NO_MATCH`: Vermelho (`#EF4444`)
    - `OVERRIDDEN / WARNING / GTT`: Âmbar (`#F59E0B`)
    - `HTTP TasyAppServer`: Azul (`#3B82F6`)
    - `PL/SQL / Procedure / Trigger`: Roxo (`#8B5CF6`)
    - `SQL / Bind / Explain Plan`: Ciano (`#06B6D4`)
- **Bibliotecas Principais:**
  - `@tanstack/react-query` (cache e gerenciamento de estado servidor REST).
  - **WebSocket nativo** (hook `useLiveTraceSocket`) para streaming em tempo real no `/ws/live-trace`.
  - `@monaco-editor/react` (visualizador read-only de PL/SQL e SQL com syntax highlighting, line decorations para linhas críticas/executadas e minimapa).
  - `@xyflow/react` (React Flow) + algoritmo `dagre` para renderização interativa do **Grafo Causal** e do **Grafo de Dependências PL/SQL**.
  - `lucide-react` para ícones técnicos consistentes.
  - `diff` / Monaco Diff Editor para o **Comparador Causal A vs B**.

---

## 2. Layout Global da Aplicação (Observability Workbench)

```text
+---------------------------------------------------------------------------------------------------+
| [● Oracle tasyhml: THICK OK] [● TasyAppServer 5.03.1842: CONECTADO (adm)] [Trace Tasy: ON/OFF]    |
| [Sessão Alvo: SID 412 / TASY] [● GRAVANDO 00:42] [Read-Only Guard: ATIVO]         [Exportar v]   |
+-------------------+-------------------------------------------------------------------------------+
| SIDEBAR           | WORKSPACE PRINCIPAL (Tabs / Split Panes Redimensionáveis)                     |
|                   |                                                                               |
| 1. Live Capture   |  +-------------------------------------------------------------------------+  |
| 2. Explicador     |  | Barra de Contexto & Filtros da View Ativa                               |  |
|    ("Por quê?")   |  +-------------------------------------------------------------------------+  |
| 3. Inspetor       |  |                                                                         |  |
|    PL/SQL & Regras|  | Conteúdo Principal (Timeline / Grafo Causal / Monaco / Matriz Regras)   |  |
| 4. Parâmetros     |  |                                                                         |  |
| 5. Diff A vs B    |  +-------------------------------------------------------------------------+  |
| 6. Catálogo Tasy  |  | Drawer / Painel Inferior ou Lateral: Evidência Bruta (JSON/SQL/Binds)   |  |
| 7. Sessões Salvas |  +-------------------------------------------------------------------------+  |
+-------------------+-------------------------------------------------------------------------------+
```

### 2.1. Top Status Bar (Sempre Visível)
1. **Indicador Oracle HML (`GET /api/health`):** mostra host/service (`tasyhml`), modo (`THICK`), latência e badge de permissões (`CapabilityProbe`: se `V$SQL` / `DBMS_MONITOR` estão disponíveis ou restritos).
2. **Indicador `TasyAppServer`:** mostra status de login (`adm` ou outro usuário), botão rápido de **Login / Trocar Perfil-Estabelecimento**, e **Botão Toggle Trace Nativo Tasy** (`POST /api/tasy/trace/toggle`).
3. **Seletor de Sessão & Controle de Gravação:** iniciar/pausar captura (`POST /api/capture/start` e `stop`), cronômetro e contador de eventos recebidos via WebSocket.
4. **Badge `Read-Only Guard`:** deixa visível que consultas de debug são somente leitura (e sinaliza claramente se o usuário abrir o modo de Preview `SELECT`).

---

## 3. Workspaces e Fluxos Detalhados

### 3.1. Workspace 1 — Live Capture (`Proxy TasyAppServer` + `Oracle Timeline`)

Permite acompanhar em tempo real tudo o que acontece enquanto o usuário opera o Tasy HML (pelo proxy `/tasy-proxy/` ou por chamadas disparadas no Runner) e cruzar com a sessão Oracle.

#### Painel Superior — Configuração Rápida de Captura
- **Título da Captura** (ex.: `"Fechamento conta convênio 12 - Atendimento 984512"`).
- **Checkboxes de Fontes:**
  - `[x] Proxy HTTP TasyAppServer` (exibe link clicável para abrir o Tasy HML via proxy + indicador de chamadas interceptadas).
  - `[x] Monitorar Sessão Oracle (V$SESSION / V$SQL / V$OPEN_CURSOR)` com **Picker de Sessões Oracle** (`GET /api/oracle/sessions`) filtrável por `USERNAME`, `OSUSER`, `MACHINE`, `PROGRAM`, `MODULE`.
  - `[ ] Ativar Trace Nativo Tasy (WebNative/setTraceActive)`.
  - `[ ] Ativar DBMS_MONITOR da Sessão (se liberado no CapabilityProbe)`.
- **Mini API Runner TasyAppServer (Aba colapsável):** permite disparar manualmente qualquer endpoint capturado ou endpoint padrão (`WebNative/activateFunction`, `WParameter/getParameterNames`, `WContextMenu/obtainProcedureParameters`, `CalculationProvider/calculationExecute`, `CorSis_FK/*`, `/resources/service/<Classe>/<Metodo>`) sem sair do debugger.

#### Painel Central — Waterfall / Timeline Sincronizada
- Lista cronológica unificada com barra de duração proporcional (estilo Chrome DevTools / Jaeger):
  - **Filtros:** Tipo (`ALL`, `HTTP`, `SQL`, `PLSQL`, `RULE_BLOCK`, `WARNING`), Texto livre (`URL`, `SQL_ID`, `Tabela`, `Procedure`), Duração mínima (`> 50ms`), Somente correlacionados.
  - **Colunas:** `Hora (ms)` | `Origem` | `Método / Tipo` | `Alvo (Endpoint / SQL_ID / Objeto PL/SQL)` | `Feature / Bind Chave` | `Linhas / Status` | `Duração` | `Ação`.
  - **Ação rápida por linha:** botão **"Explicar este evento →"** que gera e abre o `CausalTrace` diretamente no Workspace 2!

#### Painel Inferior/Lateral — Inspetor do Evento Selecionado
Abas contextuais conforme o tipo do evento:
- **HTTP TasyAppServer:** Headers (`Active-Feature-Code`, `Feature-Code`, `crsfToken`), Payload formatado (decodificando automaticamente arrays `[{tipo, valor}]` do Tasy), Resposta JSON completa (com viewer de árvore + busca), Erros `BUSINESS_RULE` destacados, e lista dos **SQLs Oracle correlacionados** (`score 0..100`).
- **SQL Oracle:** `SQL_FULLTEXT` formatado no Monaco Editor, tabela de **Bind Variables Reais (`V$SQL_BIND_CAPTURE`)**, botão **"Copiar SQL com Binds substituídos"**, aba **Explain Plan (`V$SQL_PLAN`)** em árvore destacando `TABLE ACCESS FULL` / custos altos, e botão **"Analisar Dependências das Tabelas/Procedures deste SQL"**.

---

### 3.2. Workspace 2 — Explicador Causal ("Por que chegou nesse resultado?")

Tela principal para responder: *"O que aplica ali para chegar naquele resultado?"*.

#### Barra de Entrada / Seletor de Alvo (Suporta 3 modos)
1. **A partir de uma Captura / Evento:** escolhe `captureId` ou `httpEventId` / `sqlId`.
2. **Por Função / Objeto Tasy:** escolhe `CD_FUNCAO` (ex.: `6001`), nome de `PROCEDURE` / `PACKAGE` / `VIEW` / `RELATORIO`.
3. **Com Contexto de Registro (Key-Value Dinâmico):** editor dinâmico de pares chave-valor detectados no esquema (ex.: `NR_ATENDIMENTO`, `CD_CONVENIO`, `CD_ESTABELECIMENTO`, `CD_PERFIL`, `NM_USUARIO`, `NR_LOTE_CONTABIL`, `DT_REFERENCIA`) + botão **"Gerar Explicação Causal"** (`POST /api/explain/build`).

#### Card de Resumo Executivo (Topo da Explicação)
- **Veredicto Claro:** Badge de resultado (`SUCCESS`, `BUSINESS_RULE_BLOCK`, `EMPTY_RESULT`, `ERROR`, `STATIC_MAP`) + *Headline* explicativa.
- **KPIs da Execução:** Parâmetros Resolvidos | Regras Avaliadas (`Aplicadas` vs `Descartadas`) | Procedures/Triggers Tocadas | SQLs Executados | Alertas Técnicos (ex.: `GTT SYS$SESSION`, `TRUNCATE`, `Objeto INVALID`).
- **Botões:** `Comparar com outro caso (Diff)` | `Exportar Markdown` | `Exportar Bundle ZIP`.

#### Visualização em 2 Modos Alternáveis (Abas Principais)

1. **Aba 1: Checklist Causal Passo a Passo (Narrativa Auditável)**
   - Lista numerada (`Passo 1`, `Passo 2`, ...) em linguagem direta ligando cada evidência:
     - Ex.: `Passo 1 [Entrada]` -> Ação na Função / Endpoint X com contexto `{...}`.
     - Ex.: `Passo 2 [Parâmetro]` -> Parâmetro `IE_CENTRO_CUSTO` resolvido como `'N'` (nível Perfil `12`), sobrescrevendo Global `'S'`.
     - Ex.: `Passo 3 [PL/SQL]` -> Procedure `TASY.XYZ` linha `142` entrou no ramo `ELSE` por conta do parâmetro anterior.
     - Ex.: `Passo 4 [Regra]` -> Regra `#402` (`REGRA_...`) **APLICADA ✅** (3 critérios deram match); Regra `#401` **DESCARTADA ❌** (`CD_SETOR_ATENDIMENTO`: esperado `14`, real `4`).
     - Ex.: `Passo 5 [SQL/Dados]` -> Query executada retornou `0 linhas` / `14 linhas` (com aviso de GTT se aplicável).
   - Clicar em qualquer passo abre a evidência exata no painel direito (código-fonte na linha exata, registro da regra ou SQL com binds).

2. **Aba 2: Grafo Causal Interativo (React Flow)**
   - Renderização visual dos nós (`HTTP_REQUEST` → `FUNCTION` → `PARAMETER` → `RULE` → `PROCEDURE` → `TRIGGER` → `VIEW` → `SQL` → `GTT` → `RESULT`).
   - Filtros no canvas: ocultar nós `REJECTED` (ou destacá-los em vermelho tracejado), agrupar por camada, busca por texto no grafo, zoom-to-fit e mini-map.
   - Ao clicar em um nó ou aresta, exibe um **Inspector Drawer** lateral com metadados completos e botão para abrir o código no Monaco Editor.

3. **Aba 3: Matriz de Regras Avaliadas (`RuleEvaluator`)**
   - Tabela estruturada com filtro (`Todas`, `Aplicadas ✅`, `Preteridas ⚠️`, `Descartadas ❌`, `Inativas/Expiradas`).
   - Ao expandir qualquer linha de regra, exibe a **tabela critério a critério**:
     - Coluna da Regra | Operador/Tipo | Valor Configurado na Regra | Valor do Registro/Contexto | Status (`MATCH ✅` / `WILDCARD ⚪` / `FAIL ❌`).

4. **Aba 4: Pilha de Parâmetros Resolvidos (`ParameterResolver`)**
   - Mostra cada parâmetro lido na função/código, o **Valor Efetivo Final**, o **Nível Vencedor** (`Usuário` > `Perfil` > `Estabelecimento` > `Sistema`) e uma barra expansível mostrando os valores nos demais níveis que foram sobrescritos.

5. **Aba 5: Alertas Estruturais & Armadilhas Tasy**
   - Lista destacada de comportamentos críticos detectados automaticamente:
     - Tabelas temporárias `GTT (SYS$SESSION)` e pontos de `TRUNCATE`;
     - Dependência de `NM_USUARIO` / `SYS_CONTEXT`;
     - `EXECUTE IMMEDIATE` / `EXEC_SQL_DINAMICO` (onde análise estática pode ter pontos dinâmicos);
     - Triggers `ENABLED` disparadas implicitamente em `INSERT/UPDATE/DELETE`;
     - Objetos `INVALID` encontrados na árvore de dependência.

---

### 3.3. Workspace 3 — Inspetor Profundo de PL/SQL, Triggers, Views & Dependências

- **Busca Global em Código Fonte (`GET /api/inspect/search-source`):**
  - Campo de busca com suporte a Regex em toda a `ALL_SOURCE` do schema `TASY` (ex.: procurar onde uma tabela, erro, mensagem ou função específica é usada em todo o sistema!).
- **Split-Pane de Código + Estrutura:**
  - **Esquerda:** Árvore de Dependências Recursiva (`Procedure` → `Subchamadas` → `Views` → `Tabelas` → `Triggers acopladas`).
  - **Centro:** **Monaco Editor Read-Only** com:
    - Decorações visuais laterais nos blocos `IF/ELSIF`, `CURSOR`, `EXECUTE IMMEDIATE`, leituras de `PARAMETRO` e tabelas de `REGRA`;
    - Breadcrumb clicável de navegação entre objetos dependentes;
    - Expansor de **Views**: botão para ver o `SQL` original da View e expandir subviews em cadeia.
  - **Direita:** Painel *Outline* listando: Parâmetros `IN/OUT`, Cursores, Tabelas Lidas vs Gravadas, Triggers vinculadas e Objetos Inválidos.
- **Aba "Preview `SELECT` Seguro" (`POST /api/replay/select-preview`):**
  - Permite extrair uma query de cursor ou `SELECT` do código, preencher os `:binds` em um formulário tipado e executar **somente `SELECT`** (limitado a 200 linhas pelo backend) para inspecionar o resultado real e o `EXPLAIN PLAN`.

---

### 3.4. Workspace 4 — Parâmetros Tasy (Explorador Dedicado)

- Pesquisa por `CD_FUNCAO`, número do parâmetro, palavra-chave na descrição ou tabela de parâmetro descoberta.
- Matriz comparativa rápida: selecione **2 Estabelecimentos** ou **2 Perfis/Usuários** para ver imediatamente quais parâmetros diferem entre eles na mesma função!

---

### 3.5. Workspace 5 — Comparador Causal A vs B (`Diff Engine`)

Interface dedicada para investigar casos do tipo *"Por que o caso A deu certo e o caso B não?"*:
1. Selecionar **Cenário A** e **Cenário B** (dois `traceId`s capturados, ou mesmo fluxo com dois registros/perfis diferentes).
2. **Resumo de Divergências (Top Badges):** `X Parâmetros diferentes` | `Y Regras divergiram` | `Z SQLs/Binds diferentes`.
3. **4 Sub-abas de Diff Lado a Lado:**
   - **Parâmetros:** destaca somente os que tiveram valor efetivo ou nível vencedor diferente.
   - **Regras:** mostra regras que mudaram de `APPLIED ↔ REJECTED` e exatamente qual critério virou.
   - **SQLs & Binds:** compara valores das bind variables e quantidade de linhas retornadas (`ROWS_PROCESSED`).
   - **Texto / PL-SQL / JSON Output:** usa o **Monaco Diff Editor** para comparar payloads/respostas JSON ou resultados finais lado a lado.

---

### 3.6. Workspace 6 — Catálogo Tasy & Diagnóstico de Permissões

- **Visão do Catálogo Descoberto (`GET /api/catalog/summary`):**
  - Abas filtráveis por classificação automática: `Tabelas de Regras`, `Tabelas de Parâmetros`, `Metadados/Funções`, `Logs/Auditoria`, `GTTs (Temporárias)`, `Objetos Inválidos`.
  - Ao clicar em qualquer tabela, exibe suas colunas (`ALL_TAB_COLUMNS`), chaves estrangeiras/constraints (`ALL_CONSTRAINTS`) e triggers associadas (`ALL_TRIGGERS`).
- **Painel de Capacidades Oracle (`GET /api/capabilities`):**
  - Mostra claramente com ícones verdes/âmbar quais recursos de diagnóstico estão habilitados para o usuário Oracle configurado (`ALL_SOURCE`, `V$SESSION`, `V$SQL`, `V$SQL_BIND_CAPTURE`, `V$SQL_PLAN`, `DBMS_MONITOR`).

---

### 3.7. Workspace 7 — Sessões Salvas & Exportação

- Histórico persistido em SQLite das capturas e análises causais, com tags, anotações manuais do analista e busca por texto.
- **Exportação:**
  - **Markdown Técnico (`.md`):** relatório estruturado estilo auditoria com tabelas de parâmetros, regras aplicadas/descartadas, fluxo Mermaid do grafo causal, queries e evidências.
  - **JSON Completo (`.json`):** snapshot integral do `CausalTrace` para reimportação ou compartilhamento.
  - **Pacote Completo (`.zip`):** Markdown + JSON + fontes PL/SQL extraídos dos objetos envolvidos.

---

## 4. Requisitos Não-Funcionais de UX & Performance

1. **Virtualização de Listas:** usar virtualização (ex.: `@tanstack/react-virtual`) na Timeline ao vivo e nas tabelas de catálogo/regras (o schema do Tasy possui milhares de objetos e um trace pode capturar centenas de SQLs).
2. **Responsividade e Atalhos de Teclado (DevTools Style):**
   - `Ctrl+K` / `Cmd+K`: Command Palette global (ir direto para função `cd_funcao`, objeto PL/SQL, `SQL_ID` ou trace salvo).
   - `F8`: Iniciar / Pausar gravação ao vivo.
   - `Esc`: Fechar Inspector Drawer / modais.
3. **Resiliência a Degradação Graciosa:**
   - Se o usuário Oracle atual não tiver permissão em alguma view `V$*` (ex.: `V$SQL_BIND_CAPTURE` ou `DBMS_MONITOR`), a UI **não deve quebrar**: exibe banner informativo discreto indicando exatamente qual visão faltou e mantém 100% funcionais o Proxy `TasyAppServer`, o Analisador Estático PL/SQL, a Resolução de Parâmetros, a Avaliação de Regras e as demais visões permitidas.
4. **Feedback Transparente de Carga:**
   - Buscas em `ALL_SOURCE` ou grafos recursivos profundos devem exibir progresso/cancelamento (`AbortController`) e limites configuráveis de profundidade e resultados para manter a interface fluida.
