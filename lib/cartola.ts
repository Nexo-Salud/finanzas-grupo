// Lector de la "Consulta de movimientos de Cuentas Corrientes" (cartola del banco en Excel).
// Convierte la cartola tal como se descarga del banco en movimientos listos para importar.

export type MovCartola = {
  incluir: boolean
  tipo: 'ingreso' | 'gasto'
  descripcion: string
  categoria: string
  monto: number
  fecha: string            // AAAA-MM-DD (la que se guardará)
  fechaBanco: string       // AAAA-MM-DD (la que trae el banco)
  referencia: string
  nota?: string
  categoriaSugerida: string  // la que propuso el sistema (si la cambias, se aprende)
  patron: string             // nombre de la contraparte, para aprender la categoría
  traspaso?: boolean         // movimiento entre cuentas propias (no es venta ni gasto)
}
export type Regla = { patron: string; tipo: 'ingreso' | 'gasto'; categoria: string }
export type ResultadoCartola = {
  mes: string                                   // AAAA-MM del período principal
  movimientos: MovCartola[]
  saldos: { fecha: string; saldo: number }[]    // último saldo de cada día
  avisos: string[]
}

const norm = (s: any) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim()
const pad2 = (n: number) => String(n).padStart(2, '0')

function aFecha(v: any): string {
  if (v === null || v === undefined || v === '') return ''
  if (typeof v === 'number') {                         // número de serie de Excel
    const d = new Date(Math.round((v - 25569) * 86400000))
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`
  }
  if (v instanceof Date) return `${v.getFullYear()}-${pad2(v.getMonth() + 1)}-${pad2(v.getDate())}`
  const s = String(v).trim()
  let m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  return ''
}
function aNumero(v: any): number {
  if (v === null || v === undefined || v === '') return 0
  if (typeof v === 'number') return v
  const n = Number(String(v).replace(/[$\s]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'))
  return isNaN(n) ? 0 : n
}
const ultimoDiaMes = (mes: string) => {
  const [y, m] = mes.split('-').map(Number)
  return `${mes}-${pad2(new Date(y, m, 0).getDate())}`
}

// Categoría que pone el banco (o tú en la columna CATEGORIA) → categoría de la plataforma
const MAPA_CATEGORIA: [RegExp, string][] = [
  [/^CREDITO DE PROVEEDORES|^PROVEEDOR/, 'Proveedores'],
  [/^REMUNERACION/, 'Remuneraciones'],
  [/HONORARIO/, 'Boletas de honorarios'],
  [/^RETIRO SOCIO/, 'Retiro socio'],
  [/^SEGURIDAD/, 'Seguridad'],
  [/^MANTENCION/, 'Mantención'],
  [/^IMPUESTO/, 'Impuestos'],
  [/^ASESORIA CONTABLE/, 'Asesoría contable'],
  [/^LEYES SOCIALES/, 'Leyes sociales'],
  [/^TARJETA DE CREDITO/, 'Tarjeta de crédito'],
  [/^PRESTAMO/, 'Préstamos'],
  [/^ARRIENDO/, 'Arriendos pagados'],
  [/CONTROLFARMA|SOFTWARE/, 'Controlfarma software'],
  [/^COMISION TUU/, 'Comisión TUU'],
  [/^OTRO EGRESO|^GASTOS? GENERAL/, 'Gastos generales'],
]
// Reglas por descripción (se usan cuando no hay categoría o el banco puso "proveedores" de forma genérica)
const REGLAS_DESCRIPCION: [RegExp, string][] = [
  [/PREVIRED/, 'Leyes sociales'],
  [/S\.?I\.?I\.?(\s|$)/, 'Impuestos'],
  [/COM\.? ?MANTENCION/, 'Mantención'],
  [/PROSEGUR/, 'Seguridad'],
  [/T\. ?CREDITO|TARJETA DE CREDITO|PAGO AUTOMATICO T/, 'Tarjeta de crédito'],
  [/PAGO CUOTA CREDITO/, 'Préstamos'],
  [/SERVICIOS INFORMATIC/, 'Controlfarma software'],
]

// Cartola oficial (sin columna CATEGORIA): se reconoce la contraparte por la descripción
const REGLAS_CARGO: [RegExp, string][] = [
  [/PROVEFARMA|MEDIVEN|CLINICAL MARKET|RAMIREZ Y SANCHEZ|DROGUERIA|LABORATORIO NATURA|76\.187\.287|SOCIEDAD FARMACEUT/, 'Proveedores'],
  [/CASANGA/, 'Asesoría contable'],
]
const REGLAS_ABONO: [RegExp, string][] = [
  [/HAULMER/, 'Ventas tarjeta (TUU)'],
  [/ASOCIACION FARMAC/, 'Otros ingresos'],
]

// Nombre de la contraparte, sin prefijos del banco (ej: "Transf a María Henriquez" → "MARIA HENRIQUEZ")
export function patronDe(desc: string): string {
  const d = norm(desc).replace(/^\d{9}[\dK]\s+/, '')
    .replace(/^(TRANSF\.?INTERNET A|TRANSF\.? ?(A|DE)?|PAGO EN LINEA|PAGO PROVEEDOR|COMPRA|TRASPASO INTERNET A)\s+/, '')
  const palabras = d.split(/[^A-Z0-9.*-]+/).filter(w => w.length >= 3)
  return palabras.slice(0, 2).join(' ')
}
function coincide(patron: string, desc: string) {
  const d = norm(desc)
  const ws = patron.split(' ').filter(Boolean)
  return ws.length > 0 && ws.every(w => d.includes(w))
}

function categoriaDe(catBanco: string, desc: string): string {
  const c = norm(catBanco), d = norm(desc)
  const generica = !c || /^CREDITO DE PROVEEDORES/.test(c)
  if (generica) for (const [re, cat] of REGLAS_DESCRIPCION) if (re.test(d)) return cat
  for (const [re, cat] of MAPA_CATEGORIA) if (re.test(c)) return cat
  if (!c) return 'Gastos generales'
  // Categoría escrita a mano que no está en el mapa: se respeta tal cual (con mayúscula inicial)
  const t = String(catBanco).trim().toLowerCase()
  return t.charAt(0).toUpperCase() + t.slice(1)
}

export function esCartolaBanco(matriz: any[][]): boolean {
  return matriz.some(f => {
    const cols = Array.from(f || [], norm)
    return cols.includes('MONTO') && cols.some(c => c.startsWith('DESCRIPCION')) && cols.some(c => c.startsWith('CARGO'))
  })
}

export function leerCartola(matriz: any[][], opciones: { moverPagosInicioMes: boolean; reglas?: Regla[] } = { moverPagosInicioMes: true }): ResultadoCartola {
  const avisos: string[] = []
  const reglas = opciones.reglas || []
  // Titular y RUT de la empresa (encabezado de la cartola): sirven para reconocer depósitos de efectivo y traspasos propios
  let titular = '', rutEmpresa = ''
  for (const f of matriz.slice(0, 15)) {
    const cols = Array.from(f || [], (c: any) => String(c ?? '').trim())
    const iT = cols.findIndex(c => /^SR\.? ?\(A\)/i.test(c)); if (iT >= 0) titular = norm(cols.slice(iT + 1).find(c => c) || '')
    const iR = cols.findIndex(c => /^RUT EMPRESA/i.test(c)); if (iR >= 0) rutEmpresa = (cols.slice(iR + 1).find(c => c) || '').replace(/[^0-9kK]/g, '').toUpperCase().padStart(10, '0')
  }
  const titularCorto = titular.split(' ').slice(0, 2).join(' ')
  const iH = matriz.findIndex(f => {
    const cols = Array.from(f || [], norm)
    return cols.includes('MONTO') && cols.some(c => c.startsWith('DESCRIPCION'))
  })
  if (iH < 0) throw new Error('No se encontró la fila de títulos de la cartola (MONTO / DESCRIPCIÓN MOVIMIENTO).')
  const H = Array.from(matriz[iH], norm)
  const col = (pred: (h: string) => boolean) => H.findIndex(pred)
  const cMonto = col(h => h === 'MONTO'), cDesc = col(h => h.startsWith('DESCRIPCION')), cFecha = col(h => h === 'FECHA')
  const cSaldo = col(h => h === 'SALDO'), cCA = col(h => h.startsWith('CARGO')), cNMov = col(h => h.includes('MOVIMIENTO') && h.startsWith('N'))
  const cCat = col(h => h.startsWith('CATEGORIA'))
  if (cMonto < 0 || cDesc < 0 || cFecha < 0) throw new Error('A la cartola le faltan columnas (MONTO, DESCRIPCIÓN o FECHA).')

  type Fila = { tipo: 'ingreso' | 'gasto'; desc: string; prefijo: string; catBanco: string; monto: number; fecha: string; nmov: number; saldo: number | null }
  const filas: Fila[] = []
  let i = iH + 1
  for (; i < matriz.length; i++) {
    const f = matriz[i] || []
    const fecha = aFecha(f[cFecha])
    const montoRaw = aNumero(f[cMonto])
    if (!fecha || !montoRaw) {
      if (filas.length > 0 && Array.from(f).every((c: any) => c === null || c === undefined || c === '')) continue
      if (filas.length > 0 && !fecha) break
      continue
    }
    const ca = cCA >= 0 ? norm(f[cCA]) : ''
    const tipo: 'ingreso' | 'gasto' = ca === 'A' ? 'ingreso' : ca === 'C' ? 'gasto' : (montoRaw < 0 ? 'gasto' : 'ingreso')
    filas.push({
      tipo,
      desc: String(f[cDesc] ?? '').trim().replace(/^\d{9}[\dkK]\s+/, '').replace(/\s+/g, ' '),
      prefijo: (String(f[cDesc] ?? '').trim().match(/^(\d{9}[\dkK])\s/)?.[1] || '').toUpperCase(),
      catBanco: cCat >= 0 ? String(f[cCat] ?? '') : '',
      monto: Math.abs(montoRaw),
      fecha,
      nmov: cNMov >= 0 ? parseInt(String(f[cNMov] ?? '').replace(/\D/g, '')) || 0 : 0,
      saldo: cSaldo >= 0 && f[cSaldo] !== null && f[cSaldo] !== undefined && f[cSaldo] !== '' ? aNumero(f[cSaldo]) : null,
    })
  }
  if (filas.length === 0) throw new Error('La cartola no tiene movimientos.')

  // Mes principal = el que tiene más movimientos
  const cuenta: Record<string, number> = {}
  filas.forEach(f => { cuenta[f.fecha.slice(0, 7)] = (cuenta[f.fecha.slice(0, 7)] || 0) + 1 })
  const mes = Object.entries(cuenta).sort((a, b) => b[1] - a[1])[0][0]
  const [yM, mM] = mes.split('-').map(Number)
  const sig = new Date(yM, mM, 1)
  const mesSig = `${sig.getFullYear()}-${pad2(sig.getMonth() + 1)}`

  // Saldos: el del último movimiento de cada día (mayor N° de movimiento)
  const porDia: Record<string, { nmov: number; saldo: number }> = {}
  filas.forEach(f => {
    if (f.saldo === null) return
    const x = porDia[f.fecha]
    if (!x || f.nmov > x.nmov) porDia[f.fecha] = { nmov: f.nmov, saldo: f.saldo }
  })
  const saldos = Object.entries(porDia).map(([fecha, v]) => ({ fecha, saldo: v.saldo })).sort((a, b) => a.fecha.localeCompare(b.fecha))

  const PAGOS_FIN_MES = ['Remuneraciones', 'Boletas de honorarios', 'Retiro socio']
  const movimientos: MovCartola[] = filas.map(f => {
    const patron = patronDe(f.desc)
    const d = norm(f.desc)
    let categoria = '', nota: string | undefined, traspaso = false
    if (rutEmpresa && f.prefijo === rutEmpresa) {
      traspaso = true; categoria = 'Traspaso entre cuentas'; nota = 'traspaso entre cuentas propias: no es venta ni gasto (desmarcado)'
    } else if (f.catBanco.trim()) {
      categoria = f.tipo === 'gasto' ? categoriaDe(f.catBanco, f.desc) : 'Transferencias recibidas'
    } else {
      const aprendida = reglas.find(r => r.tipo === f.tipo && coincide(r.patron, f.desc))
      if (aprendida) categoria = aprendida.categoria
      else if (f.tipo === 'ingreso') {
        if (titularCorto && d.includes(titularCorto)) categoria = 'Ventas contado'
        else categoria = (REGLAS_ABONO.find(([re]) => re.test(d)) || [null, 'Transferencias recibidas'])[1]
      } else {
        if (/HUMERIANO GATICA/.test(d)) categoria = f.monto >= 500000 ? 'Arriendos pagados' : 'Gastos generales'
        else categoria = (REGLAS_CARGO.find(([re]) => re.test(d)) || REGLAS_DESCRIPCION.find(([re]) => re.test(d)) || [null, ''])[1]
        if (!categoria) { categoria = 'Gastos generales'; nota = 'revisa la categoría' }
      }
    }
    let fechaFinal = f.fecha
    if (opciones.moverPagosInicioMes && f.tipo === 'gasto' && f.fecha.slice(0, 7) === mesSig && parseInt(f.fecha.slice(8, 10)) <= 5 && PAGOS_FIN_MES.includes(categoria)) {
      fechaFinal = ultimoDiaMes(mes); nota = `pagado el ${f.fecha.slice(8, 10)}/${f.fecha.slice(5, 7)}, cuenta en ${mes}`
    }
    return { incluir: !traspaso, tipo: f.tipo, descripcion: f.desc, categoria, categoriaSugerida: categoria, patron, traspaso, monto: f.monto, fecha: fechaFinal, fechaBanco: f.fecha, referencia: f.nmov ? `MOV-${f.nmov}` : '', nota }
  })
  const nTraspasos = movimientos.filter(m => m.traspaso).length
  if (nTraspasos) avisos.push(`${nTraspasos} traspaso(s) entre cuentas propias quedaron desmarcados: no son ventas ni gastos.`)

  // Bloque "ingreso de dinero" (contado / débito / crédito / transferencia / otros) y comisión TUU
  const iI = matriz.findIndex((f, k) => k > iH && Array.from(f || [], norm).includes('CONTADO'))
  if (iI >= 0) {
    const Hi = Array.from(matriz[iI], norm)
    const defs: [string, string][] = [['CONTADO', 'Ventas contado'], ['DEBITO', 'Ventas débito'], ['CREDITO', 'Ventas crédito'], ['TRANSFERENCIA', 'Transferencias recibidas'], ['OTROS INGRESOS', 'Otros ingresos']]
    const sumaCol = (c: number) => {
      let t = 0
      for (let k = iI + 1; k < matriz.length; k++) t += aNumero((matriz[k] || [])[c])
      return t
    }
    const fin = ultimoDiaMes(mes)
    defs.forEach(([h, cat], k) => {
      const c = Hi.findIndex(x => x === h)
      if (c < 0) return
      const total = sumaCol(c)
      if (total > 0) movimientos.push({ incluir: true, tipo: 'ingreso', descripcion: `Resumen ingresos ${mes} - ${cat.toLowerCase()}`, categoria: cat, categoriaSugerida: cat, patron: '', monto: total, fecha: fin, fechaBanco: fin, referencia: `ING-${mes}-${pad2(k + 1)}` })
    })
    const cTUU = Hi.findIndex(x => x.startsWith('COMISION'))
    if (cTUU >= 0) {
      const tuu = sumaCol(cTUU)
      if (tuu > 0) movimientos.push({ incluir: true, tipo: 'gasto', descripcion: `Comisión TUU ${mes}`, categoria: 'Comisión TUU', categoriaSugerida: 'Comisión TUU', patron: '', monto: tuu, fecha: fin, fechaBanco: fin, referencia: `TUU-${mes}` })
    }
    // Si hay resumen de ingresos, los abonos sueltos del banco probablemente ya están ahí: se dejan desmarcados
    const abonos = movimientos.filter(m => m.tipo === 'ingreso' && m.referencia.startsWith('MOV-') && !m.traspaso)
    if (abonos.length) {
      abonos.forEach(m => { m.incluir = false; m.nota = 'abono del banco: posiblemente ya incluido en el resumen de ingresos' })
      avisos.push(`La cartola trae ${abonos.length} abono(s) además del resumen de ingresos. Quedaron desmarcados para no duplicar; márcalos si corresponde.`)
    }
  } else {
    avisos.push('Los ingresos se toman de los abonos del banco: pagos de TUU (tarjetas), depósitos de efectivo y transferencias de clientes.')
  }
  if (Object.keys(cuenta).length > 1) {
    const otros = Object.keys(cuenta).filter(k => k !== mes).map(k => `${cuenta[k]} de ${k}`).join(', ')
    avisos.push(`Período principal: ${mes}. También trae ${otros}.`)
  }
  return { mes, movimientos, saldos, avisos }
}
