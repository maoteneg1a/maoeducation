# Auleka Play

La ruta pública `/play` funciona sin cuenta. El docente elige un banco, una dinámica y entre 1 y 300 equipos o participantes individuales. En Gran carrera cada acierto suma 100 puntos. En Cajas misteriosas el grupo elige una caja y descubre el valor de la pregunta. En Cuatro esquinas se asigna una esquina a cada letra de A a D. Cada alumno juega por separado. Carga el curso, pega una lista de nombres o indica cuántos participantes numerados hay. Los números del proyector corresponden al orden de la lista privada.

## Demostración

1. En la computadora conectada al proyector, abrir `/play/pantalla`.
2. En el celular, abrir `/play` en el mismo sitio, indicar la cantidad de equipos, elegir Gran carrera y pulsar Jugar.
3. Pulsar Conectar pantalla en el celular y escribir el código en la computadora. Ambos dispositivos deben alcanzar la misma aplicación y API. Una dirección de localhost solo sirve en la propia computadora.
4. Marcar A, B, C o D por alumno o equipo. Se puede cambiar la opción o tocarla otra vez para borrarla. Al revelar se suman los puntos de cada acierto. Las respuestas en blanco quedan en cero. Se puede corregir el puntaje antes de avanzar. En retos orales, mostrar el criterio y marcar los aciertos manualmente.
5. Al terminar, pulsar Salir para cerrar la sala. Se puede iniciar otra dinámica con el mismo contenido.

## Contenido

Desde Crear o importar se pueden escribir preguntas o copiar una instrucción para ChatGPT y pegar el JSON generado. Revisar la exactitud y la respuesta marcada antes de guardar. Los bancos se guardan en el navegador. La vista institucional separa los bancos por usuario e institución. La vista libre comparte bancos entre quienes usen el mismo perfil. Evitar datos personales. No hay llamadas a modelos de pago.

## Límites de la primera versión

Las salas viven hasta tres horas en memoria de una instancia de API. Se pierden al reiniciar el servidor y el control se pierde al recargar el celular. La pantalla consulta cada segundo. Cualquier persona con el código puede ver la proyección. Para escalar a varias instancias se necesita almacenamiento compartido. No requiere migraciones. Para validar la API ejecutar `pnpm --filter api test src/modules/play`.

## Equipos del curso

Con una sesión de docente, rector o administrador, abrir **Aula y gestión académica → Auleka Play → elegir juego → Usar mi curso de Auleka**. Requiere Asistencia habilitada y permisos de lectura de configuración académica y asistencia. Desde Asistencia también se puede pulsar **Formar equipos en Auleka Play** tras guardar los cambios para llevar la selección de clase, fecha y hora. Pulsar **Cargar lista** en Cuatro esquinas o indicar la cantidad de equipos y pulsar **Cargar lista y repartir** en las otras dinámicas.

Se consultan las asignaciones autorizadas del año activo. Desde Play se usa la jornada de hoy o la última hora registrada hoy para la materia. Desde Asistencia se conserva la selección de origen. No se piden fecha ni hora. Las ausencias y faltas justificadas se excluyen del reparto inicial. Quienes llegan tarde o aún no tienen registro se incluyen. Revisar el listado antes de comenzar.

El sorteo distribuye entre 1 y 300 equipos con una diferencia máxima de una persona. El docente puede mover integrantes o elegir «No juega». Cambiar el número de equipos vuelve a sortear a quienes participan. Se puede consultar la distribución durante la partida desde **Mis equipos**. El marcador muestra nombres de equipo o números de participante y puntos. No escribir nombres de estudiantes en las etiquetas públicas de los equipos. La lista privada se mantiene en memoria, sin modificar asistencia ni calificaciones.

## Jugar o formar equipos

En `/play` se puede elegir **Solo equipos**, indicar la cantidad, personalizar nombres y sortear una lista pegada con una persona por línea. Cambiar a **Jugar** conserva los equipos. En `/aula/play` se usa el mismo flujo dentro de la navegación institucional. La cantidad comienza vacía. El máximo de 300 coincide con la capacidad del registro de asistencia por hora.

Desde una situación de aprendizaje, **Crear retos en Auleka Play** prepara cinco retos orales editables a partir del título. También se puede escribir un tema desde Play. Se usan plantillas con criterios para evaluación docente.

Durante el juego, la ruleta sortea sin repetir hasta completar una vuelta. El docente puede registrar insignias de participación, colaboración, esfuerzo y respuestas acertadas. Al finalizar, el proyector muestra los totales de insignias por categoría y el docente ve el detalle por alumno y pregunta antes de salir. El historial local conserva las últimas 100 partidas por perfil con marcadores y totales, sin la lista individual. Se puede filtrar por curso.

Con permisos de actividades y calificaciones y una lista institucional, **Convertir en actividad evaluable** crea bajo confirmación una actividad sin publicar, para una materia propia y período abierto. El enlace a Calificaciones permite revisar el trabajo individual en el flujo habitual. Play no guarda notas automáticas.
