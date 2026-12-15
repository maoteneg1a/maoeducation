# Estrategia AULEKA para profesores individuales — diciembre 2026

## Decisión

- Prueba completa de 15 días, sin tarjeta.
- Un único plan anual: USD 19,99 para los primeros 100 pagos aprobados; luego USD 29,99.
- Sin renovación automática mientras se utilicen enlaces personales de PayPhone.
- Al vencer: consulta y exportación disponibles; se bloquean solamente las escrituras.
- PayPhone es el canal principal y transferencia bancaria el respaldo.
- Activación manual: el profesor registra monto, método, número de transacción único y comprobante; AULEKA verifica el movimiento y aprueba un año.
- EDUCA ECUADOR forma parte de la propuesta para profesores individuales. La IA queda fuera de esta tarifa hasta medir su costo variable.

## Referencias de mercado

| Producto | Precio observado | Lectura estratégica |
|---|---:|---|
| FISMATT SAI (Ecuador) | USD 3,99/mes; USD 35/año | Referente local especializado; valida un precio anual superior a USD 29. |
| Planbook | USD 20/año | Ancla internacional de entrada. |
| Additio | EUR 13,99/año estándar; EUR 29,99/año Pro AI | Separa funciones base de funciones con costo variable. |
| iDoceo Connect | Desde EUR 3,50/mes | Refuerza que USD 19,99–29,99/año es una oferta accesible. |

Fuentes consultadas:

- https://fis-matt.com/
- https://planbook.com/teachers
- https://additioapp.com/planes-profesores/
- https://idoceo.net/pricing/
- https://help.payphone.app/hc/es/articles/58744343474843-Cobrar-paso-a-paso-en-Payphone-Personal
- https://help.payphone.app/hc/es/articles/51717700647323--D%C3%B3nde-puedo-ver-el-detalle-de-los-cobros-en-Payphone-Personal
- https://docs.payphone.app/api-sale
- https://docs.payphone.app/notificacion-externa

## Operación del cobro actual

1. AULEKA muestra exclusivamente el enlace correspondiente al precio vigente.
2. El profesor paga en PayPhone y vuelve a AULEKA.
3. Registra el número de transacción y adjunta el comprobante.
4. El administrador compara número, monto y fecha con **Movimientos** de PayPhone.
5. Si coincide, aprueba el pago y concede 365 días; si no coincide, lo rechaza explicando el motivo.

Los enlaces personales no notifican de forma confiable qué cuenta de AULEKA pagó. No debe activarse una cuenta solamente por una captura: el número debe existir en PayPhone y el sistema impide reutilizarlo.

## Evolución

Al obtener PayPhone Business, migrar a API Sale con `clientTransactionId` ligado a la institución y notificación externa autorizada. Mantener la verificación manual como contingencia. Medir registro → aula creada → primera nota → uso de EDUCA ECUADOR → pago para optimizar la conversión hacia el objetivo de 100 docentes.
