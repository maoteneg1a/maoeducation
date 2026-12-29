# Planes personales de Auleka

La prueba de 15 días permite conocer Pro sin tarjeta. Auleka Play se puede explorar sin cuenta en /play. El docente puede guardar sus bancos en la cuenta, llevar notas y asistencia y generar boletines con Starter. Starter permite activar dos materias distintas de Educa Ecuador por aula y año lectivo. La materia se activa al confirmar la preparación del envío, aunque después falle el conector. Consultas, paralelos y reenvíos de la misma materia no consumen otro cupo. En Play se pueden guardar dos bancos nuevos por aula y mes calendario de Ecuador continental, incluidas importaciones y copias de Community. Los bancos existentes se pueden editar y jugar sin límite. Pro y la prueba no tienen estos dos topes. Los permisos de IA se administran aparte.

| Tarifa inicial | USD/año | Condición |
| --- | ---: | --- |
| Starter | 9,99 | Aula personal |
| Pro fundador | 19,99 | Primeras 100 aulas con un pago Pro fundador aprobado |
| Pro regular | 29,99 | Nuevas aulas Pro cuando se agoten los cupos |

## Administración

1. Entra con el rol propietario en /platform/subscriptions y abre «Planes personales».
2. Crea los enlaces de cobro en PayPhone. Comprueba el destinatario y el importe de cada uno antes de pegarlos. Cambiar el precio en Auleka no modifica el cobro en PayPhone.
3. Publica los importes, los tres enlaces distintos de ppls.me y el límite de cupos. Comprueba /personal#planes y /subscription después de recargar. La página pública muestra la oferta para nuevas aulas.
4. Conserva los enlaces históricos de tarifas fundadoras. Si cambia el precio, la renovación usa el importe y el enlace del primer pago aprobado. Si solo cambia el enlace de la misma tarifa, se usa el nuevo.
5. En la bandeja de revisión, comprueba el número, fecha, monto y recepción del dinero en los movimientos reales. Revisa la vigencia propuesta y aprueba o rechaza con una explicación. Un comprobante por sí solo no activa una suscripción.

Solo cuentan las aulas personales distintas con pagos aprobados como fundadores. Las renovaciones y los pagos institucionales no consumen cupos. Abrir un enlace o enviar un comprobante no reserva plaza. Si se agota el último cupo durante la revisión, concilia el cobro con el docente antes de decidir. Nunca solicites un segundo pago sin comprobar el primero.

## Despliegue

Aplica las migraciones 20261229130000_personal_payment_verification y 20261229140000_personal_plan_usage y genera el cliente Prisma antes de publicar la API, la web y la landing. Configura PUBLIC_API_URL y PUBLIC_APP_URL en la landing y permite su origen en la API. Verifica que /api/v1/subscription/personal-offer devuelva la oferta pública. Las instituciones siguen usando su gestión de vigencia y sus comprobantes anteriores.
