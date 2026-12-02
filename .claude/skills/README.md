# Skills de diseño del proyecto

Skills de terceros para diseñar y auditar la web pública, las demos y el panel. Claude Code las
carga solas desde esta carpeta. Se copiaron el 24/10/2026 y se revisó su contenido antes de subirlas.

| Skill | Origen (commit) | Licencia | Para qué |
| --- | --- | --- | --- |
| `frontend-design` | [anthropics/skills](https://github.com/anthropics/skills) `dbd4588` | Apache 2.0 (`LICENSE.txt`) | Dirección visual de la web pública y `/probar-demo`; evita el diseño genérico. |
| `web-design-guidelines` | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) `063bee9` + [web-interface-guidelines](https://github.com/vercel-labs/web-interface-guidelines) | MIT | Auditoría de accesibilidad, foco, formularios, estados y animación. |
| `react-best-practices` | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) `063bee9` | MIT | Rendimiento de React y Next.js. |
| `impeccable` | [pbakaus/impeccable](https://github.com/pbakaus/impeccable) `2bb6563` (v4.7.0) | Apache 2.0 (`LICENSE`, `NOTICE.md`) | `critique`, `audit`, `polish` y demás comandos de diseño. |

Cambios respecto del original, a propósito:

- **`impeccable` va sin la carpeta `scripts/`.** Su lanzador descarga y ejecuta un binario la
  primera vez; no se sube código ejecutable de terceros al repo. La skill tiene un camino previsto
  para eso («Launcher unavailable»): lee `PRODUCT.md` y `DESIGN.md` si existen y sigue con las
  guías de `reference/`. El detector automático y el modo `live` no están disponibles.
- **`web-design-guidelines` lee una copia local** (`guidelines.md`) en lugar de bajar las reglas de
  internet en cada revisión.
- **`react-best-practices`:** la guía completa se renombró de `AGENTS.md` a `GUIA-COMPLETA.md`,
  para que ninguna herramienta la tome como instrucciones del proyecto. Se quitó su README de
  mantenimiento.

`slop-monstruo` es de Axel ([axellaban/Slop-monstruo](https://github.com/axellaban/Slop-monstruo) `d27c4f9`, MIT, con el aviso de SlopMonster de Jack Roberts en `LICENSE`). Revisa textos en español buscando marcas de escritura de IA, y se activa con «pasalo por Slop Monstruo» o «humanizá esto». Se copió el 02/12/2026 sin la carpeta `.github/`, porque su workflow no corre desde una subcarpeta. El checker (`slop_monstruo.py`) usa solo la biblioteca estándar de Python. `segunda_pasada.py` llama a la CLI de la otra familia de modelos que esté instalada (`codex` o `claude`), con la suscripción y sin claves.

Para actualizar una skill: volver a copiarla del repo de origen, revisar el diff y anotar el commit acá.

Además, `qa-turnia` es propia del proyecto: el QA de producción (ver [`QA_TURNIA.md`](../../QA_TURNIA.md)).

`laboratorio-sofi` también es propia: evalúa las charlas del Laboratorio de Sofi y propone mejoras con la suscripción de Claude Code o ChatGPT, **nunca con la API con clave** (regla en [`AGENTS.md`](../../AGENTS.md) y [`PLAN_LABORATORIO_SOFI.md`](../../PLAN_LABORATORIO_SOFI.md)).
