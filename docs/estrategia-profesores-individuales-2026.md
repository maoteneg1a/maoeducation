# Auleka Docente

La prueba dura 15 días y no requiere tarjeta. El plan personal incluye calificaciones, asistencia, boletines, Excel, Educa Ecuador para todas las materias, Play sin cupo mensual de bancos y Community. La IA conserva sus permisos y cupos independientes.

| Momento | Precio inicial | Condición |
| --- | ---: | --- |
| Primer año | USD 9,99 | Aula personal sin pagos aprobados |
| Renovaciones | USD 19,99 al año | Aula con al menos un pago aprobado, incluso si ya venció |

## Administración

1. Entra con el rol propietario en /platform/subscriptions y abre «Auleka Docente».
2. Verifica el concepto, el destinatario y el importe de los dos enlaces de PayPhone. Cambiar un precio en Auleka no cambia lo que cobra PayPhone.
3. Publica los precios y enlaces. Comprueba la portada, /personal#planes y /subscription. La landing muestra ambos precios. Solo el aula autenticada recibe su enlace de pago.
4. Antes de aprobar, comprueba número de transacción, fecha e importe en los movimientos reales. Revisa la vigencia sugerida y aprueba o rechaza con una explicación.

No hay renovación automática. Los pagos pendientes y rechazados no consumen el precio inicial. Las instituciones conservan su flujo propio.

## Despliegue

Publicar API, web y landing coordinadamente. Se utilizan las migraciones del PR #260 sin cambios. La configuración anual se guarda en teacherAnnualPricing y se inicializa con los dos enlaces de USD 9,99 y USD 19,99. No se reasignan pagos ni se modifican fechas de prueba.
