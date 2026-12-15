# Arquitectura de IA docente rentable

## Decisión

AULEKA no debe reemplazar sus reglas académicas con un modelo generativo. Se adopta una arquitectura híbrida:

1. Código determinístico para leer Excel, validar notas, calcular promedios, generar alertas y persistir información.
2. Modelo económico para comprender estructuras desconocidas, clasificar columnas y devolver JSON estricto.
3. Modelo pedagógico de mayor calidad únicamente para planificaciones, clases y materiales que realmente requieren redacción.
4. Confirmación docente antes de importar, alterar notas o generar documentos oficiales.

## Importador inteligente

El archivo se abre en el navegador. A la API se envían como máximo 10 hojas, 20 filas y 100 columnas de perfil; nombres y documentos se reemplazan por patrones (`TEXT_4_WORDS`, `ID_10_DIGITS`). Primero se prueban reglas locales. La IA se usa solo cuando la confianza es menor a 85%.

La primera implementación reconoce nómina, nombres separados o combinados, documento y fecha de nacimiento. El contrato ya devuelve columnas de actividades, proyecto, examen, promedio y escala para extender el mismo flujo a calificaciones sin cambiar la arquitectura.

Cada institución tiene hasta 20 análisis de IA por mes. Los formatos comunes no consumen IA y deben convertirse más adelante en huellas de plantilla reutilizables.

## Revisión de `asistente-docente`

Se deben trasladar estas ideas:

- idempotencia obligatoria por generación;
- costo registrado por función y usuario;
- recuperación de fragmentos pertinentes de documentos, no documentos completos;
- salida estructurada validada;
- planificación como artefacto DOCX/PDF, no solo texto de chat;
- clases y materiales vinculados a su planificación fuente;
- generación puntual de fichas, rúbricas, cuestionarios, solucionarios y audio;
- edición de una sola sección sin regenerar y volver a cobrar todo el documento.

No se debe copiar todavía su plataforma paralela, autenticación, PostgreSQL ni PWA: AULEKA ya dispone de esas capas. Tampoco debe reemplazarse el planificador actual hasta ejecutar una evaluación A/B con los mismos casos curriculares.

## Estrategia de modelos y costos

| Función | Estrategia | Tope recomendado |
|---|---|---:|
| Reconocer Excel | Reglas; modelo económico solo como excepción | 20 análisis/mes |
| Explicar alertas | Plantillas determinísticas; IA bajo solicitud | 10/mes en plan individual |
| Planificación | Modelo pedagógico, JSON estricto y contexto curricular reducido | 2 completas/mes incluidas |
| Clase desde planificación | Modelo económico/medio con fragmentos recuperados | 10/mes |
| Material descargable | Generar bajo solicitud, reutilizar resultado | créditos separados |
| Audio | Texto primero; sintetizar una sola vez y guardar | créditos separados |

El modelo configurado en `asistente-docente` es `gpt-6.1-terra`, mientras AULEKA usa `claude-sonnet-5`. No hay evidencia local suficiente para declarar uno superior: el paso correcto es crear un conjunto de 10 planificaciones reales anonimizadas, medir calidad ciega, tokens, costo y correcciones del docente. Para clasificación de Excel se configura por defecto `gpt-5.6-luna`, separado del modelo pedagógico.

## Métricas obligatorias

- porcentaje de archivos resueltos sin IA;
- costo promedio por archivo y por docente activo;
- confianza automática y correcciones manuales;
- importaciones confirmadas/abandonadas;
- costo por planificación, clase y material;
- porcentaje de contenido aceptado sin regeneración;
- conversión a pago después de importar y descubrir alertas/reportes.

## Siguientes incrementos

1. Editor de mapeo cuando la confianza sea baja.
2. Importación de actividades y notas con vista previa y transacción atómica.
3. Creación guiada de aula, materias, consolidado y alertas desde el archivo confirmado.
4. Biblioteca de plantillas por huella estructural.
5. Generador de clases/materiales dentro de AULEKA usando documentos y currículo existentes.
6. Evaluación A/B del planificador actual contra el flujo de `asistente-docente` antes de sustituirlo.
