"""Genera el modelo de datos (PlantUML) desde el esquema real de PostgreSQL."""
import collections, re, sys
D = sys.argv[1]
cols = collections.OrderedDict()
nulo = {}
for l in open(f'{D}/columnas.txt'):
    t, _, c, _, udt, n = l.rstrip('\n').split('|')
    cols.setdefault(t, []).append((c, udt))
    nulo[(t, c)] = n == 'YES'
pk, uq, fk = {}, collections.defaultdict(set), []
for l in open(f'{D}/restricciones.txt'):
    t, tipo, nombre, defi = l.rstrip('\n').split('|', 3)
    cs = [x.strip() for x in re.search(r'\(([^)]*)\)', defi).group(1).split(',')]
    if tipo == 'p': pk[t] = cs
    elif tipo == 'u':
        if len(cs) == 1: uq[t].add(cs[0])
    else:
        ref = re.search(r'REFERENCES (\w+)\((\w+)\)', defi)
        fk.append((t, cs[0], ref.group(1), ref.group(2)))
tipos = {'int4': 'integer', 'int2': 'smallint', 'bool': 'boolean', 'timestamptz': 'timestamptz'}
grupos = [
  ('Cuentas y acceso', ['usuarios', 'consentimientos', 'tokens_refresco']),
  ('Trazado, tarifas y flota', ['trazados', 'sentidos', 'puntos_ruta', 'puntos_referencia', 'tarifas', 'conductores', 'vehiculos']),
  ('Operación', ['jornadas', 'abordajes', 'calificaciones', 'reportes', 'demanda_por_tramo']),
  ('Catálogo MTT (solo lectura)', ['catalogo_lineas', 'catalogo_calles', 'catalogo_puntos']),
]
fkcols = {(t, c) for t, c, _, _ in fk}
out = ['@startuml 10-modelo-de-datos', '!include estilo.iuml',
       'skinparam EntityBackgroundColor #FFFFFF', 'skinparam EntityBorderColor #1F2023',
       'skinparam ClassHeaderBackgroundColor #F4F5F7', 'skinparam ClassBackgroundColor #FFFFFF', 'skinparam ClassAttributeFontSize 11',
       'skinparam linetype ortho', 'skinparam nodesep 30', 'skinparam ranksep 50',
       'hide circle', 'hide empty members',
       'title Modelo de datos: PostgreSQL 16 (18 tablas, 24 claves foráneas) y MongoDB 7 (3 colecciones)', '']
for g, ts in grupos:
    out.append(f'package "{g}" {{')
    for t in ts:
        out.append(f'  entity {t} {{')
        claves = pk.get(t, [])
        for c, u in cols[t]:
            if c in claves:
                pre = '<b>PK</b> ' + ('<i>FK</i> ' if (t, c) in fkcols else '')
            elif (t, c) in fkcols:
                pre = '<i>FK</i> '
            else:
                pre = ''
            extra = ' <size:10>UQ</size>' if c in uq[t] else ''
            nn = '' if nulo[(t, c)] else ' <size:10>NN</size>'
            out.append(f'    {pre}{c} : {tipos.get(u, u)}{nn}{extra}')
            if c == claves[-1] if claves else False:
                out.append('    --')
        out.append('  }')
    out.append('}')
# Relaciones (pata de gallo). 1:1 si la FK es la PK completa o es unica.
for t, c, rt, rc in fk:
    unica = pk.get(t) == [c] or c in uq[t]
    hijo = '|o' if unica else '}o'
    padre = 'o|' if nulo[(t, c)] else '||'
    out.append(f'{rt} {padre[::-1]}--{"o|" if unica else "o{"} {t}')
out += ['', 'package "MongoDB (colecciones con validador $jsonSchema)" {',
  '  entity "avisos_espera" as av <<colección>> {',
  '    solicitud_id : uuid', '    pasajero_id : uuid <size:10>UQ</size>', '    sentido_id : uuid', '    jornada_id : uuid | null',
  '    estado : pendiente…cancelado', '    personas : 1 a 4', '    codigo : 100 a 900 | null', '    ubicacion : GeoJSON (2dsphere)',
  '    responder_antes, expira_en : date (TTL)', '  }',
  '  entity "ubicaciones_vehiculos" as ub <<colección>> {',
  '    jornada_id, vehiculo_id, sentido_id : uuid', '    ubicacion : GeoJSON (2dsphere)', '    velocidad_kmh, asientos_disponibles',
  '    registrada_en : date (TTL 24 h)', '  }',
  '  entity "registro_eventos" as re <<colección>> {',
  '    tipo : 10 tipos de evento', '    usuario_id : uuid | null', '    direccion_ip, detalle', '    ocurrido_en : date (TTL 90 días)', '  }',
  '}',
  'av ..> usuarios : pasajero_id', 'av ..> jornadas : jornada_id', 'ub ..> jornadas : jornada_id', 're ..> usuarios : usuario_id',
  '', 'legend right',
  '  <b>PK</b> clave primaria   <i>FK</i> clave foránea   NN no nulo   UQ único',
  '  Índices únicos parciales: una jornada abierta por conductor y por auto;',
  '  un código por auto entre los grupos a bordo (abordajes).',
  '  Las líneas punteadas desde MongoDB son referencias por id, sin clave foránea.',
  'endlegend', '@enduml']
print('\n'.join(out))
