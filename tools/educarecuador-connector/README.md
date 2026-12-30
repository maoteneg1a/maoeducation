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
3. Inicia sesión en Educar Ecuador. El conector abre **Calificación Ordinaria**, busca la materia y compara sin escribir. El avance aparece en un panel dentro del portal.
4. Revisa el resumen y pulsa **Cargar**. El conector espera la respuesta del portal en cada nota, sale, vuelve a entrar y compara con lo guardado; repite solo lo que no quedó. No cierres ni cambies la pestaña. **Detener** para entre una nota y otra.
5. Al terminar, el panel dice qué coincide y qué falta. **Terminar** borra los datos preparados.

Si el panel no aparece, abre la materia y usa los botones de la extensión: **Previsualizar coincidencias** y **Cargar notas confirmadas**. En ese caso recarga el portal y compara otra vez para confirmar lo que quedó en el servidor.

El aviso «Datos Guardados» del portal no basta como prueba: puede aparecer aunque el guardado haya fallado. Por eso se vuelve a leer del servidor.

### Letras, Inicial y Preparatoria

El conector solo escribe números. Si encuentra letras en la materia, se detiene. En las materias que AULEKA marca como cualitativas y en los grados con informe cualitativo exige una prueba de que el portal acepta números: una nota ya guardada o un campo numérico.

### Preparatoria

En AULEKA abre **Educa Ecuador** y pulsa **Enviar Preparatoria**. El conector recorre los ámbitos de «Currículo integrador por ámbitos de aprendizaje» y escribe una letra solo si coinciden el código **y** el texto del indicador. Los demás indicadores se enumeran para registrarlos a mano.

Esa tabla no muestra la cédula: el estudiante se reconoce por su nombre completo. No se escribe nada a homónimos ni a nombres que no coinciden. «NE» y lo pendiente no se envían, y nunca se borra una letra del portal.

Inicial no se carga.

### Todas las materias

En AULEKA abre **Educa Ecuador**, elige el período y pulsa **Enviar todas mis materias**. El resto es igual: iniciar sesión, revisar y pulsar **Cargar**.

Una materia se omite, con su motivo, si no hay una única fila con el mismo nombre, grado y paralelo, si no se confirma el trimestre o si la mayoría de los estudiantes no coincide.

Los estudiantes se buscan por cédula, nunca por posición. Si a la cédula solo le falta el cero inicial, se acepta únicamente cuando también coincide el nombre completo.

La extensión no conoce ni almacena la contraseña. Los promedios preparados se guardan únicamente en Chrome durante un máximo de 24 horas. No modifica campos deshabilitados o de solo lectura.
Antes de habilitar la carga compara obligatoriamente la materia y el grado preparados con el encabezado visible en Educar Ecuador. Si AULEKA prepara sexto y el portal está abierto en tercero, se detiene. El paralelo debe confirmarse visualmente porque la vista interna del portal no siempre lo muestra.
