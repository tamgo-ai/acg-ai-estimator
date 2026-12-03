# ACG AI Estimator — RO Auditor

Lee un estimado de CCC ONE y lista las operaciones que se realizan (o que el fabricante exige) y no están cobradas, cada una con su importe, su justificación en inglés y la fuente que la respalda. El estimador aprueba línea a línea, copia el supplement y registra qué pagó la aseguradora. El sistema aprende de eso.

No depende de ALLDATA ni de RepairLogic: la base de conocimiento son reglas propias de ACG, el historial de ROs de ACG y los procedimientos que el taller descarga con sus propias suscripciones.

## Estado (v0.2)

| Pieza | Estado |
| --- | --- |
| Motor de auditoría determinista (`src/engine`) | Hecho y probado |
| 30 reglas semilla (`rules/core.json`) | Hechas, **todas sin verificar** |
| Guardado: ROs, versiones, decisiones, pagos, procedimientos (`src/store`) | Hecho y probado (archivo en disco) |
| Procedimientos OEM por RO + biblioteca general | Hecho y probado |
| Pasada de IA con cita verificada (`src/ai`) | Filtro probado; **la llamada a Claude no se ha ejecutado contra la API** |
| Aprendizaje automático: supplements, pagos, rendimiento por regla | Hecho y probado |
| Firma de reglas y horas del taller | Hecho y probado |
| Lector de PDF de CCC ONE (`src/parser`) | Escrito; **sin probar contra un PDF real** |
| Login y permisos | **No hay**: poner detrás de VPN o autenticación antes de cargar datos reales |
| Supabase | Esquema escrito, sin conectar |

37 tests (`npm test`) y prueba de extremo a extremo de todas las pantallas con el RO de ejemplo.

## Arrancar

```bash
npm install
cp .env.example .env.local   # ANTHROPIC_API_KEY para leer PDF y para la pasada de IA
npm test
npm run build && npm start   # http://localhost:3000 → "Open demo RO"
```

Sin `ANTHROPIC_API_KEY` todo funciona con estimados en JSON; solo quedan apagados el lector de PDF y la pasada de IA.

`DATA_DIR` (por defecto `./data`) guarda todo: tiene que ser un disco persistente y entrar en las copias de seguridad. Está en `.gitignore`.

## Pantallas

- **Repair orders**: lista de ROs y subida de estimados. Subir un supplement con el mismo número de RO añade una versión.
- **RO**: estimado a la izquierda, hallazgos a la derecha. Confirmar equipamiento ADAS, aprobar o "Not performed", registrar la respuesta de la aseguradora, adjuntar procedimientos y lanzar la pasada de IA.
- **Library**: conocimiento general (position statements, estándares de ACG, notas por aseguradora), por marca.
- **Learning**: qué añadieron los supplements que ninguna regla cubre, rendimiento por regla, dinero por aseguradora. Se recalcula solo.
- **Rules**: firmar cada regla, poner el tiempo del taller, apagarla.

## Dónde van los repair procedures

1. **El procedimiento de un coche concreto** se adjunta en su RO ("Attach PDF"). El taller lo descarga del portal del fabricante con su suscripción. Se lee solo para ese RO.
2. **Lo que vale para muchas reparaciones** va a Library, con su marca.

La pasada de IA lee el estimado contra esos documentos y propone lo que exigen y falta.

## Cómo decide

1. **Parseo.** Claude transcribe el PDF; el código suma las líneas y las compara con los totales impresos. Si no cuadra, el RO queda en revisión y no se audita.
2. **Reglas.** Disparador + línea esperada. Si se cumple el disparador y ninguna línea cubre la operación, hay hallazgo.
3. **IA sobre documentos.** Cada propuesta debe citar un documento con una frase literal. El código busca esa frase en el texto del PDF: si no está, la propuesta se descarta. Si coincide con un hallazgo de regla, se le añade como evidencia en vez de duplicarlo. La IA nunca pone horas ni dólares.
4. **Valoración.** Horas × tarifa del propio RO, en código. Si el tiempo sale de la base de CCC: "Per database".
5. **Prioridad.** Importe × probabilidad de que esa aseguradora lo pague.
6. **Decisión humana.** Para copiar el supplement hay que confirmar que cada operación aprobada se realiza.

## Cómo aprende

El modelo no se entrena. Aprende el sistema, de tres fuentes:

- **Supplements.** Con dos versiones del mismo RO, compara y saca qué se añadió. Lo que ninguna regla cubre aparece en Learning como "Rules to write next".
- **Pagos.** Cada respuesta registrada (Paid, Partial, Denied) ajusta la probabilidad de pago de esa operación con esa aseguradora, suavizada para que dos casos no den 0 % ni 100 %.
- **Decisiones.** Lo que los estimadores marcan como "Not performed" queda por regla: una regla con muchos descartes hay que revisarla.

Escribir una regla nueva sigue siendo trabajo de una persona, en `rules/core.json`.

## Antes de usarlo con dinero real

- Probar el lector de PDF con 20 estimados reales y ajustar el prompt de `src/parser/claude.ts`.
- Ejecutar la pasada de IA con procedimientos reales (BMW, Mercedes) y revisar qué descarta.
- Que un estimador sénior firme las 30 reglas y ponga los tiempos del taller. Los tiempos por defecto son provisionales, no publicados.
- Completar las fuentes que dicen "verify section before use".
- Poner login.
- Confirmación legal del uso interno de P-pages y procedimientos OEM.

## Lo que no hace

- No escribe en CCC ONE.
- No sugiere trabajo que no se realiza: marca omisiones y el estimador responde por cada línea.
- No comparte procedimientos entre ROs ni los redistribuye.

Especificación en [`docs/SPEC.md`](docs/SPEC.md). Línea de comandos: `npm run audit:ro`, `npm run mine`, `npm run parse`.
