// =====================================================================
// Migracion 002 (EVA 4): el aviso de espera pasa a ser una solicitud a
// un colectivo, con estado y codigo de grupo. Cambia el validador de
// avisos_espera y agrega dos indices. Va junto con
// bd/postgres/migraciones/002_flujo_avisos.sql.
//
// Solo hace falta en una base creada antes de este cambio, como la del
// servidor. Una base nueva ya lo trae (inicio/01_colecciones.js).
// Se puede ejecutar mas de una vez. Correr con la cuenta duena:
//   docker compose exec -T mongo sh -c 'cat > /tmp/migracion.js && mongosh --quiet \
//     -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin \
//     --file /tmp/migracion.js' < ../bd/mongo/migraciones/002_avisos_solicitud.js
// Al final debe decir «validador con estado: true».
// =====================================================================

const bd = db.getSiblingDB('colectivos');

const UUID = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

const puntoGeoJson = {
  bsonType: 'object',
  required: ['type', 'coordinates'],
  additionalProperties: false,
  properties: {
    type: { enum: ['Point'] },
    coordinates: {
      bsonType: 'array',
      minItems: 2,
      maxItems: 2,
      items: [
        { bsonType: 'number', minimum: -76.0, maximum: -66.0, description: 'longitud (Chile)' },
        { bsonType: 'number', minimum: -56.5, maximum: -17.0, description: 'latitud (Chile)' },
      ],
    },
  },
};

// Mismo validador que inicio/01_colecciones.js.
bd.runCommand({
  collMod: 'avisos_espera',
  validator: {
      $jsonSchema: {
        bsonType: 'object',
        required: ['pasajero_id', 'sentido_id', 'ubicacion', 'distancia_ruta_m',
                   'personas', 'creado_en', 'expira_en'],
        additionalProperties: false,
        properties: {
          _id: { bsonType: 'objectId' },
          pasajero_id: { bsonType: 'string', pattern: UUID },
          sentido_id: { bsonType: 'string', pattern: UUID },
          ubicacion: puntoGeoJson,
          distancia_ruta_m: { bsonType: 'int', minimum: 0 },
          personas: { bsonType: 'int', minimum: 1, maximum: 4 },
          creado_en: { bsonType: 'date' },
          expira_en: { bsonType: 'date' },
          terminado_en: { bsonType: ['date', 'null'] },
          solicitud_id: { bsonType: 'string', pattern: UUID },
          jornada_id: { bsonType: ['string', 'null'], pattern: UUID },
          estado: { enum: ['pendiente', 'aceptado', 'rechazado', 'vencido', 'a_bordo', 'no_estaba', 'cancelado'] },
          responder_antes: { bsonType: 'date' },
          rechazado_por: { bsonType: 'array', maxItems: 50, items: { bsonType: 'string', pattern: UUID } },
          codigo: { bsonType: ['int', 'null'], minimum: 100, maximum: 900 },
          aceptado_en: { bsonType: ['date', 'null'] },
        },
      },
    },
});

bd.avisos_espera.createIndex({ jornada_id: 1, estado: 1 });
bd.avisos_espera.createIndex(
  { jornada_id: 1, codigo: 1 },
  { unique: true, partialFilterExpression: { estado: 'aceptado' }, name: 'codigo_unico_aceptado' },
);

print('avisos_espera: ' + bd.avisos_espera.getIndexes().length + ' indices; validador con estado: '
  + JSON.stringify(bd.getCollectionInfos({ name: 'avisos_espera' })[0].options.validator.$jsonSchema.properties.estado !== undefined));
