# Conector Auleka → Educar Ecuador

Conector controlado para cargar calificaciones sin compartir las credenciales de Educar Ecuador con AULEKA.

## Instalación local de prueba

1. Abre `chrome://extensions` en Chrome.
2. Activa **Modo desarrollador**.
3. Pulsa **Cargar extensión sin empaquetar**.
4. Selecciona esta carpeta: `tools/educarecuador-connector`.

## Uso

1. En AULEKA abre **Reportes académicos → Consolidado de calificaciones**, selecciona grado y trimestre y pulsa **Subir a Educar Ecuador**.
2. Selecciona la materia y continúa. Los promedios se transfieren directamente a la extensión; no se descarga ningún archivo.
3. Inicia sesión en Educar Ecuador y abre esa misma materia y trimestre.
4. Abre la extensión y pulsa **Previsualizar coincidencias**. No escribe nada: muestra con nombre las notas distintas, bloqueadas y no encontradas, y los estudiantes del portal que no vienen de AULEKA.
5. Pulsa **Cargar notas confirmadas**. El conector guarda cada nota en su fila, vuelve a recorrer todas las páginas para comparar y repite solo las que no quedaron, hasta tres intentos. No cierres ni cambies la pestaña del portal; si se cierra el popup, al reabrirlo se ve el resultado.
6. Recarga el portal, abre la misma materia y pulsa **Previsualizar coincidencias** para confirmar lo que quedó en el servidor.

### Letras, Inicial y Preparatoria

El conector solo escribe números. Si encuentra letras en la materia, se detiene. En las materias que AULEKA marca como cualitativas y en los grados con informe cualitativo exige una prueba de que el portal acepta números: una nota ya guardada o un campo numérico.

Inicial y Preparatoria no se cargan. Según el manual del Ministerio (Sierra-Amazonía 2023-2024, págs. 11 y 12), se elige materia y ámbito, y se registra una letra por estudiante y destreza, en una tabla sin cédula.

### Todas las materias

1. En AULEKA abre **Educa Ecuador**, elige el período y pulsa **Enviar todas mis materias**.
2. En el portal abre la lista **Calificación Ordinaria** y, en la extensión, pulsa **Previsualizar coincidencias**: entra en cada materia y compara sin escribir.
3. Pulsa **Cargar notas confirmadas**. Al terminar cada materia, el conector sale, vuelve a entrar y compara otra vez.

Una materia se omite, con su motivo, si no hay una única fila con el mismo nombre, grado y paralelo, si no se confirma el trimestre o si la mayoría de los estudiantes no coincide. Para detener el proceso, recarga la pestaña del portal.

Los estudiantes se buscan por cédula, nunca por posición. Si a la cédula solo le falta el cero inicial, se acepta únicamente cuando también coincide el nombre completo.

La extensión no conoce ni almacena la contraseña. Los promedios preparados se guardan únicamente en Chrome durante un máximo de 24 horas. No modifica campos deshabilitados o de solo lectura.
Antes de habilitar la carga compara obligatoriamente la materia y el grado preparados con el encabezado visible en Educar Ecuador. Si AULEKA prepara sexto y el portal está abierto en tercero, se detiene. El paralelo debe confirmarse visualmente porque la vista interna del portal no siempre lo muestra.
