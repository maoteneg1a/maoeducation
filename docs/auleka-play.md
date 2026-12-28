# Auleka Play

La ruta pública `/play` funciona sin cuenta. El docente elige un banco, una dinámica y entre 1 y 300 equipos o participantes individuales. En Gran carrera cada acierto suma 100 puntos. En Cajas misteriosas el grupo elige una caja y descubre el valor de la pregunta. En Cuatro esquinas se asigna una esquina a cada letra de A a D. Cada alumno juega por separado. Carga el curso, pega una lista de nombres o indica cuántos participantes numerados hay. Los números del proyector corresponden al orden de la lista privada.

## Demostración

1. En la computadora conectada al proyector, abrir `/play/pantalla`.
2. En el celular, abrir `/play` en el mismo sitio, seleccionar un banco y pulsar **Elegir juego**. Elegir **Gran carrera**, indicar la cantidad de equipos y pulsar **Jugar**.
3. Pulsar Conectar pantalla en el celular y escribir el código en la computadora. Ambos dispositivos deben alcanzar la misma aplicación y API. Una dirección de localhost solo sirve en la propia computadora.
4. En el celular, elegir el equipo o alumno y tocar su respuesta A, B, C o D. Tocar la misma opción la borra. Con una sola respuesta ya se puede pulsar **Revelar respuesta**. Para registrar más, usar **Otro alumno** u **Otro equipo**. Quienes no participan mantienen su puntaje y quedan fuera del recuento de aciertos. Si nadie contestó, basta marcar **Sin respuesta** una vez.
   Al revelar, se muestra la respuesta correcta en verde con ✓ y las opciones incorrectas elegidas en rojo con ✕. El proyector no recibe nombres de alumnos ni qué opción seleccionó cada uno. El docente puede corregir la letra antes de avanzar. Los puntos se recalculan sin sumarlos dos veces.
5. Al terminar, pulsar Salir para cerrar la sala. Se puede iniciar otra dinámica con el mismo contenido.

## Contenido

En el primer paso, **Banco de preguntas**, puedes crear, revisar y guardar un banco sin elegir juego, formar equipos ni cargar alumnos. El banco guardado queda seleccionado. Desde **Crear o importar** se pueden escribir preguntas o copiar una instrucción para ChatGPT y pegar el JSON generado. Revisar la exactitud y la respuesta marcada antes de guardar. Con sesión docente, tanto /aula/play como /play guardan los bancos en la cuenta al pulsar **Guardar en mi cuenta**. En otro dispositivo, abre Play con la misma cuenta e institución o pulsa **Actualizar bancos** si la pantalla ya estaba abierta. Sin sesión o al elegir **Modo libre**, los bancos se guardan solo en el navegador. Para recuperar uno de esos bancos, inicia sesión en el dispositivo original, abre **Importar del modo libre de este dispositivo**, revisa el banco y guárdalo en tu cuenta. Evitar datos personales. No hay llamadas a modelos de pago.

## Auleka Community

En **Aula y gestión académica → Auleka Community** cada docente, administrador o rector tiene una biblioteca privada. Los bancos antiguos aparecen en Play con la etiqueta **Este dispositivo**. Para conservar una copia en la cuenta, abrir **Revisar y editar** y pulsar **Guardar en mi cuenta**. La copia local permanece en ese dispositivo.

1. En **Mi perfil y bancos**, elegir un nombre o seudónimo, área y presentación. El perfil empieza privado. Al activar **Perfil público** y guardar, cualquier persona podrá abrir el enlace /community/{id} sin cuenta. El perfil aparecerá en el directorio de Auleka. No incluir información personal de alumnos.
2. Revisar el contenido de cada banco y elegir **Publicar**. Se comparte una copia con las respuestas y explicaciones. El servicio público no incluye correo, institución, listas de alumnos, partidas ni preferencias.
3. Para modificar una publicación, guardar los cambios en Play y pulsar **Actualizar publicación** en Community. **Retirar** oculta un banco. Hacer privado el perfil retira todas las publicaciones. Volver a activar el perfil requiere publicar de nuevo cada banco.
4. En **Explorar docentes** buscar por nombre o área y abrir un perfil. **Guardar una copia en mi Play** crea una copia privada independiente. Retirar el original no elimina las copias de otros docentes.

Para desplegar, aplicar la migración 20261227220000_auleka_community, generar el cliente Prisma y desplegar la API antes del frontend. La prueba de integración de Community solo se habilita con COMMUNITY_TEST_URL en la base local desechable community_test del puerto 55440.

## Límites de la primera versión

Las salas viven hasta tres horas en memoria de una instancia de API. Se pierden al reiniciar el servidor y el control se pierde al recargar el celular. La pantalla consulta cada segundo. Cualquier persona con el código puede ver la proyección. Para escalar a varias instancias se necesita almacenamiento compartido. No requiere migraciones. Para validar la API ejecutar `pnpm --filter api test src/modules/play`.

## Equipos del curso

Con una sesión de docente, rector o administrador, abrir **Aula y gestión académica → Auleka Play → Banco de preguntas → Elegir juego → seleccionar dinámica → Usar mi curso de Auleka**. Requiere Asistencia habilitada y permisos de lectura de configuración académica y asistencia. Desde Asistencia también se puede pulsar **Formar equipos en Auleka Play** tras guardar los cambios para llevar la selección de clase, fecha y hora. Pulsar **Cargar lista** en Cuatro esquinas o indicar la cantidad de equipos y pulsar **Cargar lista y repartir** en las otras dinámicas.

Se consultan las asignaciones autorizadas del año activo. Desde Play se usa la jornada de hoy o la última hora registrada hoy para la materia. Desde Asistencia se conserva la selección de origen. No se piden fecha ni hora. Las ausencias y faltas justificadas se excluyen del reparto inicial. Quienes llegan tarde o aún no tienen registro se incluyen. Revisar el listado antes de comenzar.

El sorteo distribuye entre 1 y 300 equipos con una diferencia máxima de una persona. El docente puede mover integrantes o elegir «No juega». Cambiar el número de equipos vuelve a sortear a quienes participan. Se puede consultar la distribución durante la partida desde **Mis equipos**. El marcador muestra nombres de equipo o números de participante y puntos. No escribir nombres de estudiantes en las etiquetas públicas de los equipos. La lista privada se mantiene en memoria, sin modificar asistencia ni calificaciones.

## Jugar o formar equipos

En `/play` se puede elegir **Solo equipos**, indicar la cantidad, personalizar nombres y sortear una lista pegada con una persona por línea. Cambiar a **Jugar** conserva los equipos. En `/aula/play` se usa el mismo flujo dentro de la navegación institucional. El acceso desde Asistencia abre directamente **Solo equipos**. La cantidad comienza vacía. El máximo de 300 coincide con la capacidad del registro de asistencia por hora.

Desde una situación de aprendizaje, **Crear preguntas en Auleka Play** abre el editor con el título de la clase. Cada pregunta necesita cuatro opciones distintas y una respuesta correcta. Si un banco anterior tiene preguntas sin opciones, usa **Revisar y editar** para completarlas. Se conservan el enunciado y las notas.

Los efectos de inicio, apertura de caja, respuesta y resultados suenan en el dispositivo del docente. Usa **Sonido activo** o **Sin sonido** antes de jugar o durante la partida para cambiar la preferencia. La cuenta institucional guarda la preferencia. En modo libre se conserva en el navegador. El proyector permanece en silencio.

Durante el juego, la ruleta sortea sin repetir hasta completar una vuelta. El docente puede registrar insignias de participación, colaboración, esfuerzo y respuestas acertadas. Al finalizar, el proyector muestra los totales de insignias por categoría y el docente ve el detalle por alumno y pregunta antes de salir. El historial local conserva las últimas 100 partidas por perfil con marcadores y totales, sin la lista individual. Se puede filtrar por curso.

Con permisos de actividades y calificaciones y una lista institucional, **Convertir en actividad evaluable** crea bajo confirmación una actividad sin publicar, para una materia propia y período abierto. El enlace a Calificaciones permite revisar el trabajo individual en el flujo habitual. Play no guarda notas automáticas.
