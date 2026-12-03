# RO Auditor — especificación v2

## Objetivo

Leer un RO o estimado de CCC ONE y devolver las líneas que faltan o están infravaloradas, con importe y fuente, para que el estimador las apruebe y las lleve al supplement.

Límites de diseño:

- Solo se marca trabajo que se realiza o que el fabricante exige y no está cobrado.
- El estimador aprueba cada línea y confirma que la operación se realiza.
- Sin fuente no hay hallazgo.
- El sistema propone; no escribe en CCC ONE.

## Cambios de la v2 frente al primer borrador

| Antes | Ahora | Por qué |
| --- | --- | --- |
| Claude parsea y se valida el total | Claude transcribe; todo importe se calcula en código y se cuadra por partes, horas por tipo de labor y horas de pintura | Un total que cuadra puede esconder dos errores que se compensan |
| 40 reglas escritas a mano | 30 reglas + minería de supplements: el sistema dice qué líneas añaden los supplements de ACG que ninguna regla cubre | Las reglas que más dinero dan son las del historial propio |
| Probabilidad de pago = % histórico | % histórico suavizado hacia la media del taller | Con dos casos, un % crudo engaña |
| Reglas activas al cargarlas | Cada regla nace `verified: false` y se muestra con aviso hasta que un estimador sénior la firma | Una regla mal escrita se multiplica por todos los RO |
| Horas sugeridas en la regla | Horas con origen declarado: `published`, `history` o `placeholder` | No presentar un tiempo por defecto como si fuera publicado |
| Aprobación por línea | Aprobación por línea + confirmación de que la operación se realiza antes de copiar el supplement | El sistema no debe facilitar cobrar trabajo no hecho |
| Módulo dentro del Centro de Comando | Repo propio con el motor como librería pura, sin dependencias de UI ni de base de datos | Se puede probar, versionar y enchufar al CRM o al RPA de CCC |
| La IA propone citando la página | La IA cita una frase literal y el código la busca en el texto del PDF; si no está, se descarta | Una cita inventada no puede llegar al estimador |
| La IA valora sus hallazgos | La IA nunca pone horas ni dólares | El precio sale de la base de CCC o del tiempo firmado por el taller |

## Entrada del RO

| Vía | Cómo llega | Fase |
| --- | --- | --- |
| PDF manual | El estimador sube el PDF | 1 (hecha, por probar con PDF reales) |
| Carpeta vigilada | CCC ONE imprime a PDF en una carpeta | 2 |
| RPA | El CCC ONE en la nube exporta los PDF | cuando el RPA esté en marcha |
| Secure Share | BMS estructurado | si aprueban la solicitud |

El equipamiento ADAS no sale del estimado: el estimador lo confirma con cuatro casillas (radar frontal, cámara de parabrisas, sensores de ángulo muerto, airbag desplegado). Sin casilla marcada, la regla de calibración no dispara.

## Base de conocimiento

| Fuente | Qué aporta | Cómo entra | Licencia |
| --- | --- | --- | --- |
| Historial de ROs de ACG | Qué se cobra y qué paga cada aseguradora | `npm run mine` | Propio |
| SCRS Guide to Complete Repair Planning | Operaciones not-included | Reglas redactadas por ACG | PDF gratuito; confirmar uso en software interno |
| P-pages (MOTOR) | Qué incluye cada tiempo | Reglas que citan la sección | Copyright de MOTOR: citar, no copiar |
| Consultas DEG | Precedentes | Enlace + resumen | Público |
| Position statements OEM | Escaneos, calibraciones, inspecciones | Enlace + resumen por marca | Públicos |
| I-CAR RTS | Requisitos de calibración | Enlace | Público |
| Procedimiento OEM de la reparación | Lo que exige el fabricante para ese VIN | El estimador lo descarga con la suscripción del taller y lo adjunta al RO | Uso interno; revisar términos de cada portal |

## Motor

Ver `README.md`, sección "Cómo decide". Formato de regla en `src/engine/types.ts` (`Rule`); reglas en `rules/core.json`.

## Fases y criterios de aceptación

| Fase | Qué | Estado | Criterio |
| --- | --- | --- | --- |
| 0. Datos | Parsear 200 ROs cerrados con sus supplements | Pendiente de datos | Cuadre de totales en ≥ 95 % de los ROs |
| 1. Auditor | Motor, reglas, pantalla | Construido | Recall ≥ 70 % de las líneas de supplement que alguna regla cubre, sobre 50 ROs |
| 2. Guardado e IA | Almacén, procedimientos OEM, biblioteca, pasada de Claude con cita verificada | Construido; IA sin ejecutar contra la API | Ningún hallazgo sin cita encontrada en el documento; un estimador sénior descarta < 30 % de lo propuesto en 30 ROs |
| 3. Aprendizaje | Pagos, probabilidad de pago real, rendimiento por regla y aseguradora, firma de reglas | Construido | 4 semanas de datos de pago por regla y aseguradora |
| 4. Producción | Login, Supabase, carpeta vigilada o RPA de CCC ONE | Pendiente | Un taller piloto usándolo a diario |

Métrica única: dólares adicionales pagados por RO frente a la media de los 6 meses anteriores.

## Preguntas abiertas

- Qué talleres y estimadores entran en el piloto.
- Quién firma las reglas (estimador sénior responsable).
- Confirmación legal del uso interno de P-pages y procedimientos OEM.
