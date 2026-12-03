# ACG AI Estimator — RO Auditor

Lee un estimado de CCC ONE y lista las operaciones que se realizan (o que el fabricante exige) y no están cobradas, cada una con su importe, su justificación en inglés y la fuente que la respalda. El estimador aprueba línea a línea y copia el supplement.

No depende de ALLDATA ni de RepairLogic: la base de conocimiento son reglas propias de ACG y el historial de ROs de ACG.

## Estado (v0.1)

| Pieza | Estado |
| --- | --- |
| Motor de auditoría determinista (`src/engine`) | Hecho, 21 tests |
| 30 reglas semilla (`rules/core.json`) | Hechas, **todas sin verificar** |
| Aprendizaje del historial: qué añaden los supplements, recall, probabilidad de pago | Hecho |
| Parser PDF → JSON con Claude + cuadre de totales (`src/parser`) | Escrito; **sin probar contra un PDF real de CCC ONE** |
| Pantalla de auditoría (Next.js) | Hecha, sin persistencia |
| Esquema Supabase (`supabase/migrations`) | Escrito, sin conectar |
| Pasada de IA con procedimientos OEM adjuntos | Fase 2 |

## Arrancar

```bash
npm install
npm test                # 21 tests del motor
npm run dev             # http://localhost:3000 → "Open sample RO"
npm run audit:ro -- fixtures/sample-estimate.json
```

Para leer PDFs hace falta `ANTHROPIC_API_KEY` (ver `.env.example`):

```bash
npm run parse -- estimado.pdf > ro.json
```

## Cómo decide

1. **Parseo.** Claude transcribe el PDF; el código suma las líneas y las compara con los totales impresos. Si no cuadra, el RO queda en revisión y no se audita. Ningún importe lo calcula el modelo.
2. **Normalización.** Cada línea se mapea a panel, lado y etiquetas (`scan_post`, `seam_sealer`, `calibration_bsm`…). Diccionario en `src/engine/panels.ts` y `normalize.ts`.
3. **Reglas.** Disparador + línea esperada. Si se cumple el disparador y ninguna línea lleva la etiqueta esperada, hay hallazgo. Dos comprobaciones relacionales: blend del panel adyacente y R&I para pintar.
4. **Valoración.** Horas × tarifa del propio RO (pintura incluye materiales). Si el tiempo sale de la base de CCC, el hallazgo va sin importe: "Per database".
5. **Prioridad.** Importe × probabilidad de que esa aseguradora lo pague, calculada del historial de ACG y suavizada para que dos casos no den 0 % ni 100 %.
6. **Decisión humana.** Aprobar o "Not performed". Para copiar el supplement hay que confirmar que cada operación aprobada se realiza.

## Aprender del historial

Una carpeta por RO con `estimate.json` (primera versión) y `final.json` (último supplement):

```bash
npm run mine -- data/history
```

Devuelve el recall del auditor contra los supplements reales, qué reglas se confirman, las líneas de supplement que ninguna regla cubre todavía (las siguientes reglas a escribir) y `stats.json` con la probabilidad de pago por aseguradora.

`data/` y los PDF están en `.gitignore`: los estimados reales de clientes no entran en el repo.

## Antes de usarlo con dinero real

- **Verificar cada regla.** Todas llevan `verified: false`. Un estimador sénior revisa disparador, justificación y fuente, y la marca.
- **Calibrar las horas.** Las reglas con `hoursBasis: "placeholder"` llevan tiempos por defecto, no tiempos publicados. Sustituirlos por los de ACG (`npm run mine`) o por la sección exacta de las P-pages.
- **Completar las fuentes.** Donde pone "verify section before use" falta la sección exacta.
- **Probar el parser** con 20 PDF reales y ajustar el prompt de `src/parser/claude.ts`.
- **Marca.** Los colores están en cuatro variables al principio de `src/app/globals.css`; hay que poner la paleta y el logo oficiales de ACG.

## Lo que no hace

- No escribe en CCC ONE.
- No guarda textos de terceros (P-pages, procedimientos OEM de agregadores): solo reglas propias, enlaces y resúmenes.
- No sugiere trabajo que no se realiza: marca omisiones, y el estimador responde por cada línea.

Especificación completa en [`docs/SPEC.md`](docs/SPEC.md).
