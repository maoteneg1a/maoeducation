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
4. Abre la extensión y pulsa **Previsualizar coincidencias**.
5. Revisa encontrados, bloqueados y ausentes. Solo entonces pulsa **Cargar notas confirmadas**. El conector escribe cada nota y pulsa el botón **Guardar** de esa misma fila antes de continuar con el siguiente estudiante.

La extensión no conoce ni almacena la contraseña. Los promedios preparados se guardan únicamente en Chrome durante un máximo de 24 horas. No modifica campos deshabilitados o de solo lectura.
Antes de habilitar la carga compara obligatoriamente la materia y el grado preparados con el encabezado visible en Educar Ecuador. Si AULEKA prepara sexto y el portal está abierto en tercero, se detiene. El paralelo debe confirmarse visualmente porque la vista interna del portal no siempre lo muestra.
