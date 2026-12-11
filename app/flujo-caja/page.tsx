'use client'
import { useState, useEffect, Fragment } from 'react'
import Link from 'next/link'
import { createClient } from '@supabase/supabase-js'
import { useRouter } from 'next/navigation'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || '',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''
)

type Empresa  = { id: string; nombre_corto: string; color: string }
type Saldo    = { id?: string; empresa_id: string; fecha: string; saldo: number; fuente: string }
type Fijo     = { id?: string; empresa_id: string; descripcion: string; categoria: string|null; monto: number; dia_mes: number; activo: boolean }
type Pago     = { empresa_id: string; proveedor: string; fecha_vencimiento: string; saldo: number }
type Mov      = { empresa_id: string; tipo: string; monto: number; fecha: string; categoria: string }
type Linea    = { fecha: string; concepto: string; monto: number; tipo: 'pago'|'fijo'|'venta'|'vencido'|'estimado'|'deuda'|'cobro' }
type Deuda    = { id?: string; empresa_id: string; acreedor: string; monto_original: number; saldo: number; fecha_pago: string|null; notas: string|null; tipo?: string|null }

const NAV = [
  { href:'/',             label:'Dashboard',    icon:'▦'  },
  { href:'/movimientos',  label:'Movimientos',  icon:'↕'  },
  { href:'/flujo-caja',   label:'Flujo de caja', icon:'💧', active:true },
  { href:'/caja',           label:'Caja',         icon:'💵' },
  { href:'/calendario-pago', label:'Calendario de pago', icon:'🗓️' },
  { href:'/presupuesto',  label:'Presupuesto',  icon:'🎯' },
  { href:'/alertas',      label:'Alertas',      icon:'🔔' },
  { href:'/reportes',     label:'Reportes',     icon:'📄' },
  { href:'/estados',      label:'Est. Financ.', icon:'📑' },
  { href:'/bancos',       label:'Bancos',       icon:'🏦' },
  { href:'/tributario',   label:'Documentos',   icon:'🧾' },
  { href:'/proyecciones', label:'Proyecciones', icon:'📈' },
  { href:'/usuarios',     label:'Usuarios',     icon:'👥' },
  { href:'/asistencia',     label:'Asistencia',   icon:'🕐' },
  { href:'/kpis',         label:'KPIs',         icon:'📊' },
  { href:'/ia',           label:'Análisis IA',  icon:'🧠' },
]

// Categorías que suelen repetirse todos los meses (para sugerir gastos fijos)
const CATEGORIAS_FIJAS = ['Remuneraciones','Boletas de honorarios','Honorarios','Arriendos pagados','Arriendo','Leyes sociales','Impuestos','Préstamos','Asesoría contable','Controlfarma software','Software','Seguridad','Tarjeta de crédito','Mantención','Comisión TUU','Servicios básicos','Agua Antofagasta','Retiro socio']
const MESES = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic']

const pad2 = (n: number) => String(n).padStart(2,'0')
const ymd  = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())}`
const desdeYmd = (s: string) => { const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d) }
const sumarDias = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate()+n)
const diasEntre = (a: string, b: string) => Math.round((desdeYmd(b).getTime() - desdeYmd(a).getTime())/86400000)
const corta = (s: string) => `${s.slice(8,10)} ${MESES[parseInt(s.slice(5,7))-1]}`
function fmtCLP(n: number) { return (n<0?'-':'')+'$'+Math.round(Math.abs(n)).toLocaleString('es-CL') }
function fmtM(n: number) {
  const a=Math.abs(n), s=n<0?'-':''
  if (a>=1e6) return s+'$'+(Math.round(a/1e5)/10).toLocaleString('es-CL')+'M'
  if (a>=1000) return s+'$'+Math.round(a/1000)+'K'
  return s+'$'+Math.round(a)
}
function leerLocal(k: string, def: string) { try { return localStorage.getItem(k) ?? def } catch { return def } }
function guardarLocal(k: string, v: string) { try { localStorage.setItem(k, v) } catch {} }

export default function FlujoCajaPage() {
  const router = useRouter()
  const [userEmail,          setUserEmail]          = useState('')
  const [esAdmin,            setEsAdmin]            = useState(true)
  const [empresasPermitidas, setEmpresasPermitidas] = useState<string[]>([])

  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [saldos,   setSaldos]   = useState<Saldo[]>([])
  const [fijos,    setFijos]    = useState<Fijo[]>([])
  const [deudas,   setDeudas]   = useState<Deuda[]>([])
  const [showDeuda, setShowDeuda] = useState(false)
  const [dAcr, setDAcr] = useState(''), [dSaldo, setDSaldo] = useState(''), [dFecha, setDFecha] = useState(''), [editDeuda, setEditDeuda] = useState<string|null>(null)
  const [dTipo, setDTipo] = useState<'por_pagar'|'por_cobrar'>('por_cobrar')
  const [pagos,    setPagos]    = useState<Pago[]>([])
  const [movs,     setMovs]     = useState<Mov[]>([])
  const [cargando, setCargando] = useState(true)
  const [faltaSQL, setFaltaSQL] = useState(false)
  const [error,    setError]    = useState('')

  const [empresa,     setEmpresa]     = useState('')
  const [semanas,     setSemanas]     = useState(8)
  const [saldoMinimo, setSaldoMinimo] = useState('500000')
  const [ajusteVentas, setAjusteVentas] = useState('0')
  const [saldoManual, setSaldoManual] = useState('')
  const [abierta,     setAbierta]     = useState<number|null>(0)
  const [estimarComprasSt, setEstimarComprasSt] = useState(true)
  const [showFijos,   setShowFijos]   = useState(false)
  const [guardando,   setGuardando]   = useState(false)
  // formulario de gasto fijo
  const [fDesc, setFDesc] = useState(''), [fCat, setFCat] = useState('Remuneraciones'), [fMonto, setFMonto] = useState(''), [fDia, setFDia] = useState('1')
  const [editFijo, setEditFijo] = useState<string|null>(null)

  useEffect(() => {
    setSaldoMinimo(leerLocal('flujo_saldo_minimo', '500000'))
    setAjusteVentas(leerLocal('flujo_ajuste_ventas', '0'))
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session) { router.push('/login'); return }
      const email = session.user.email || ''
      setUserEmail(email)
      const { data: perfil } = await supabase.from('usuarios_plataforma').select('rol, empresas_permitidas, modulos_permitidos').eq('email', email).single()
      if (perfil?.modulos_permitidos && perfil.modulos_permitidos.length > 0 && !perfil.modulos_permitidos.includes('/flujo-caja')) {
        router.push(perfil.modulos_permitidos[0]); return
      }
      let perms: string[] = []
      if (perfil && perfil.rol !== 'admin' && perfil.empresas_permitidas?.length > 0) {
        perms = perfil.empresas_permitidas; setEsAdmin(false); setEmpresasPermitidas(perms)
      }
      await cargarDatos(perms)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => { if (!session) router.push('/login') })
    return () => subscription.unsubscribe()
  }, [])

  async function cargarDatos(perms: string[]) {
    setCargando(true); setError('')
    try {
      let qE = supabase.from('empresas').select('id,nombre_corto,color').eq('activa', true)
      if (perms.length) qE = qE.in('id', perms)
      const { data: emps } = await qE.order('nombre_corto')
      setEmpresas(emps || [])
      const guardada = leerLocal('flujo_empresa', '')
      setEmpresa(prev => prev || ((emps||[]).some(e => e.id === guardada) ? guardada : (emps?.[0]?.id || '')))

      const desde = new Date(); desde.setMonth(desde.getMonth() - 5); desde.setDate(1)
      const todos: Mov[] = []
      for (let off = 0; off < 20000; off += 1000) {
        let q = supabase.from('movimientos').select('empresa_id,tipo,monto,fecha,categoria').gte('fecha', ymd(desde)).order('fecha').range(off, off+999)
        if (perms.length) q = q.in('empresa_id', perms)
        const { data, error } = await q
        if (error) throw error
        todos.push(...((data||[]) as Mov[]))
        if (!data || data.length < 1000) break
      }
      setMovs(todos)

      let qP = supabase.from('pagos_proveedores').select('empresa_id,proveedor,fecha_vencimiento,saldo').gt('saldo', 0).limit(2000)
      if (perms.length) qP = qP.in('empresa_id', perms)
      const { data: pg } = await qP
      setPagos((pg || []) as Pago[])

      let qS = supabase.from('saldos_banco').select('*').order('fecha', { ascending:false }).limit(500)
      if (perms.length) qS = qS.in('empresa_id', perms)
      const { data: sd, error: eS } = await qS
      let qF = supabase.from('flujo_gastos_fijos').select('*').order('dia_mes')
      if (perms.length) qF = qF.in('empresa_id', perms)
      const { data: fj, error: eF } = await qF
      setFaltaSQL(!!(eS || eF))
      setSaldos((sd || []) as Saldo[])
      setFijos((fj || []) as Fijo[])
      let qD = supabase.from('flujo_deudas').select('*').gt('saldo', 0).order('created_at')
      if (perms.length) qD = qD.in('empresa_id', perms)
      const { data: dd } = await qD
      setDeudas((dd || []) as Deuda[])
    } catch (e: any) {
      setError('Error conectando con la base de datos: ' + (e?.message || 'desconocido'))
    } finally { setCargando(false) }
  }
  async function cerrarSesion() { await supabase.auth.signOut(); router.push('/login') }

  // ── Datos de la empresa elegida ──────────────────────────────
  const hoy = new Date()
  const hoyStr = ymd(hoy)
  const emp = empresas.find(e => e.id === empresa)
  const saldoBD = saldos.filter(s => s.empresa_id === empresa).sort((a,b) => b.fecha.localeCompare(a.fecha))[0]
  const fijosEmp = fijos.filter(f => f.empresa_id === empresa && f.activo)
  const pagosEmp = pagos.filter(p => p.empresa_id === empresa && p.saldo > 0)
  const movsEmp  = movs.filter(m => m.empresa_id === empresa)
  const prestamosEmp = deudas.filter(d => d.empresa_id === empresa && Number(d.saldo) > 0)
  const deudasEmp = prestamosEmp.filter(d => d.tipo !== 'por_cobrar')
  const cobrosEmp = prestamosEmp.filter(d => d.tipo === 'por_cobrar')
  const porCobrarSinFecha = cobrosEmp.filter(d => !d.fecha_pago).reduce((a,d)=>a+Number(d.saldo),0)
  const deudaSinFecha = deudasEmp.filter(d => !d.fecha_pago).reduce((a,d)=>a+Number(d.saldo),0)

  // Venta diaria promedio: últimos 3 meses completos con ingresos (sin contar el mes en curso)
  const mesHoy = hoyStr.slice(0,7)
  const ingPorMes: Record<string, number> = {}
  movsEmp.filter(m => m.tipo === 'ingreso' && m.fecha.slice(0,7) < mesHoy).forEach(m => { ingPorMes[m.fecha.slice(0,7)] = (ingPorMes[m.fecha.slice(0,7)]||0) + Number(m.monto) })
  const mesesVentas = Object.keys(ingPorMes).sort().slice(-3)
  const diasVentas = mesesVentas.reduce((a,k) => { const [y,m] = k.split('-').map(Number); return a + new Date(y, m, 0).getDate() }, 0)
  const ventaDiariaBase = diasVentas ? mesesVentas.reduce((a,k)=>a+ingPorMes[k],0) / diasVentas : 0
  const ventaDiaria = ventaDiariaBase * (1 + (parseFloat(ajusteVentas)||0)/100)

  // Compras a proveedores: promedio diario pagado en los mismos meses (para semanas donde aún no hay facturas)
  const provPorMes: Record<string, number> = {}
  movsEmp.filter(m => m.tipo === 'gasto' && m.categoria === 'Proveedores' && mesesVentas.includes(m.fecha.slice(0,7))).forEach(m => { provPorMes[m.fecha.slice(0,7)] = (provPorMes[m.fecha.slice(0,7)]||0) + Number(m.monto) })
  const compraDiaria = diasVentas ? Object.values(provPorMes).reduce((a,v)=>a+v,0) / diasVentas : 0
  const estimarCompras = estimarComprasSt, setEstimarCompras = setEstimarComprasSt

  // Gastos fijos que caen entre dos fechas (inclusive)
  function fijosEntre(desde: string, hasta: string): Linea[] {
    const out: Linea[] = []
    if (desde > hasta) return out
    let d = new Date(desdeYmd(desde).getFullYear(), desdeYmd(desde).getMonth(), 1)
    while (ymd(d) <= hasta) {
      const ultimo = new Date(d.getFullYear(), d.getMonth()+1, 0).getDate()
      fijosEmp.forEach(f => {
        const fecha = ymd(new Date(d.getFullYear(), d.getMonth(), Math.min(f.dia_mes, ultimo)))
        if (fecha >= desde && fecha <= hasta) out.push({ fecha, concepto: f.descripcion, monto: Number(f.monto), tipo:'fijo' })
      })
      d = new Date(d.getFullYear(), d.getMonth()+1, 1)
    }
    return out
  }

  // Saldo de partida
  const manual = saldoManual.trim() !== '' ? Number(saldoManual.replace(/\D/g,'')) * (saldoManual.trim().startsWith('-') ? -1 : 1) : null
  const base = manual !== null ? { fecha: hoyStr, saldo: manual, fuente:'manual (sin guardar)' } : saldoBD ? { fecha: saldoBD.fecha, saldo: Number(saldoBD.saldo), fuente: saldoBD.fuente } : null
  const diasDesdeSaldo = base ? diasEntre(base.fecha, hoyStr) : 0
  // Si el saldo es de días anteriores, se estima lo ocurrido hasta ayer (ventas promedio − gastos fijos)
  const gapDesde = base ? ymd(sumarDias(desdeYmd(base.fecha), 1)) : hoyStr
  const gapHasta = ymd(sumarDias(hoy, -1))
  const gapFijos = base && diasDesdeSaldo > 1 ? fijosEntre(gapDesde, gapHasta) : []
  const gapVentas = base && diasDesdeSaldo > 1 ? ventaDiaria * (diasDesdeSaldo - 1) : 0
  const saldoHoy = base ? base.saldo + gapVentas - gapFijos.reduce((a,l)=>a+l.monto,0) : 0

  // Semanas (lunes a domingo), la primera parte hoy
  const lunes = sumarDias(hoy, -((hoy.getDay()+6)%7))
  const minimo = parseFloat(saldoMinimo.replace(/\D/g,'')) || 0
  let corriendo = saldoHoy
  const filas = Array.from({ length: semanas }, (_, k) => {
    const ini = k === 0 ? hoyStr : ymd(sumarDias(lunes, 7*k))
    const fin = ymd(sumarDias(lunes, 7*k + 6))
    const dias = diasEntre(ini, fin) + 1
    const lineas: Linea[] = []
    if (k === 0) {
      const venc = pagosEmp.filter(p => p.fecha_vencimiento < hoyStr)
      const tv = venc.reduce((a,p)=>a+Number(p.saldo),0)
      if (tv) lineas.push({ fecha: hoyStr, concepto: `${venc.length} factura(s) vencida(s) sin pagar`, monto: tv, tipo:'vencido' })
    }
    const agrup: Record<string, Linea> = {}
    pagosEmp.filter(p => p.fecha_vencimiento >= ini && p.fecha_vencimiento <= fin).forEach(p => {
      const nombre = p.proveedor.replace(/\s*\[\s*\]\s*$/,'')
      const key = p.fecha_vencimiento + nombre
      agrup[key] ||= { fecha: p.fecha_vencimiento, concepto: nombre, monto: 0, tipo:'pago' }
      agrup[key].monto += Number(p.saldo)
    })
    lineas.push(...Object.values(agrup), ...fijosEntre(ini, fin))
    // Deudas con fecha de pago: se descuentan esa semana (si la fecha ya pasó, en la primera semana)
    deudasEmp.filter(d => d.fecha_pago && (k===0 ? d.fecha_pago <= fin : d.fecha_pago >= ini && d.fecha_pago <= fin))
      .forEach(d => lineas.push({ fecha: d.fecha_pago! < ini ? ini : d.fecha_pago!, concepto: `Devolución a ${d.acreedor}`, monto: Number(d.saldo), tipo:'deuda' }))
    // Préstamos por cobrar con fecha: entran esa semana
    const cobros = cobrosEmp.filter(d => d.fecha_pago && (k===0 ? d.fecha_pago <= fin : d.fecha_pago >= ini && d.fecha_pago <= fin)).reduce((a,d)=>a+Number(d.saldo),0)
    // Si las facturas conocidas de la semana son menos que lo que normalmente se compra, se agrega la diferencia
    const conocidas = Object.values(agrup).reduce((a,l)=>a+l.monto,0)
    const esperadas = compraDiaria * (diasEntre(ini, fin) + 1)
    if (estimarCompras && esperadas - conocidas > 1000) lineas.push({ fecha: fin, concepto: 'Compras a proveedores estimadas (aún sin factura)', monto: esperadas - conocidas, tipo:'estimado' })
    lineas.sort((a,b) => a.fecha.localeCompare(b.fecha) || b.monto - a.monto)
    const entradas = ventaDiaria * dias + cobros
    const salidas = lineas.reduce((a,l)=>a+l.monto,0)
    const inicial = corriendo
    corriendo = corriendo + entradas - salidas
    return { k, ini, fin, inicial, entradas, salidas, final: corriendo, lineas, pagosProv: lineas.filter(l=>l.tipo!=='fijo').reduce((a,l)=>a+l.monto,0), fijosT: lineas.filter(l=>l.tipo==='fijo').reduce((a,l)=>a+l.monto,0) }
  })
  const peor = filas.reduce((a,f) => (a === null || f.final < a.final) ? f : a, null as null | typeof filas[number])
  // ¿Desde qué semana se podría devolver la deuda sin fecha sin bajar del mínimo en ninguna semana siguiente?
  const semanaParaDeuda = deudaSinFecha > 0 ? filas.find((f, i) => filas.slice(i).every(g => g.final - deudaSinFecha >= (parseFloat(saldoMinimo.replace(/\D/g,''))||0))) : undefined
  const primeraBajoMin = filas.find(f => f.final < minimo)
  const totEntradas = filas.reduce((a,f)=>a+f.entradas,0), totSalidas = filas.reduce((a,f)=>a+f.salidas,0)

  // Sugerencias de gastos fijos según los últimos 3 meses con movimientos
  const mesesGasto = Array.from(new Set(movsEmp.filter(m=>m.tipo==='gasto' && m.fecha.slice(0,7) < mesHoy).map(m=>m.fecha.slice(0,7)))).sort().slice(-3)
  const sugerencias = CATEGORIAS_FIJAS.map(cat => {
    const ms = movsEmp.filter(m => m.tipo==='gasto' && m.categoria===cat && mesesGasto.includes(m.fecha.slice(0,7)))
    if (!ms.length || !mesesGasto.length) return null
    const total = ms.reduce((a,m)=>a+Number(m.monto),0)
    const dias = ms.map(m => parseInt(m.fecha.slice(8,10))).sort((a,b)=>a-b)
    const dia = dias[Math.floor(dias.length/2)]
    return { categoria: cat, monto: Math.round(total / mesesGasto.length / 1000) * 1000, dia, veces: ms.length }
  }).filter((x): x is { categoria:string; monto:number; dia:number; veces:number } => !!x && x.monto > 0)
    .filter(s => !fijosEmp.some(f => (f.categoria||'') === s.categoria))

  async function guardarFijo(f: Omit<Fijo,'id'>, id?: string|null) {
    setGuardando(true)
    try {
      const { error } = id ? await supabase.from('flujo_gastos_fijos').update(f).eq('id', id) : await supabase.from('flujo_gastos_fijos').insert(f)
      if (error) throw error
      await cargarDatos(empresasPermitidas)
    } catch (e: any) { alertaError(e) } finally { setGuardando(false) }
  }
  async function agregarSugerencias(lista: typeof sugerencias) {
    setGuardando(true)
    try {
      const { error } = await supabase.from('flujo_gastos_fijos').insert(lista.map(s => ({ empresa_id: empresa, descripcion: s.categoria, categoria: s.categoria, monto: s.monto, dia_mes: s.dia, activo: true })))
      if (error) throw error
      await cargarDatos(empresasPermitidas)
    } catch (e: any) { alertaError(e) } finally { setGuardando(false) }
  }
  async function borrarFijo(id: string) {
    if (!confirm('¿Quitar este gasto fijo del flujo?')) return
    await supabase.from('flujo_gastos_fijos').delete().eq('id', id)
    await cargarDatos(empresasPermitidas)
  }
  async function guardarSaldoManual() {
    if (manual === null) return
    setGuardando(true)
    try {
      const { error } = await supabase.from('saldos_banco').upsert({ empresa_id: empresa, fecha: hoyStr, saldo: manual, fuente: 'manual' }, { onConflict: 'empresa_id,fecha' })
      if (error) throw error
      setSaldoManual('')
      await cargarDatos(empresasPermitidas)
    } catch (e: any) { alertaError(e) } finally { setGuardando(false) }
  }
  function alertaError(e: any) {
    const msg = String(e?.message || e)
    setError(/relation|does not exist|schema cache/i.test(msg) ? 'Falta crear las tablas del flujo de caja: ejecuta el archivo supabase-add-flujo-caja.sql en Supabase.' : 'Error: ' + msg)
  }
  function limpiarForm() { setFDesc(''); setFCat('Remuneraciones'); setFMonto(''); setFDia('1'); setEditFijo(null) }

  // Escala del gráfico
  const vals = filas.map(f => f.final).concat([0, minimo])
  const vMax = Math.max(...vals), vMin = Math.min(...vals)
  const rango = (vMax - vMin) || 1
  const alto = 170
  const yDe = (v: number) => Math.round((vMax - v) / rango * alto)

  const card = { background:'#161616', border:'1px solid rgba(255,255,255,0.08)', borderRadius:14, padding:20 } as React.CSSProperties
  const titulo = { fontSize:12, fontWeight:600, color:'#9A9A9A', textTransform:'uppercase', letterSpacing:'0.06em' } as React.CSSProperties

  return (
    <div style={{ minHeight:'100vh', background:'#0B0B0C', fontFamily:'DM Sans, sans-serif' }}>
      <input type="checkbox" id="sidebarToggle" className="sidebar-toggle-input no-print" />
      <label htmlFor="sidebarToggle" className="sidebar-toggle-btn no-print" aria-label="Abrir menu">☰</label>
      <label htmlFor="sidebarToggle" className="sidebar-overlay no-print"></label>
      <div className="app-sidebar" style={{ position:'fixed', top:0, left:0, width:220, height:'100vh', background:'#161616', borderRight:'1px solid rgba(255,255,255,0.08)', display:'flex', flexDirection:'column', padding:'0 12px 16px', zIndex:100, overflowY:'auto' }}>
        <div style={{ height:56, display:'flex', alignItems:'center', borderBottom:'1px solid rgba(255,255,255,0.08)', marginBottom:12, marginLeft:-12, marginRight:-12, paddingLeft:20, fontSize:15, fontWeight:600, color:'#B8912E' }}>
          📊 Finanzas Grupo
        </div>
        {NAV.map(item=>(
          <Link key={item.href} href={item.href} style={{ display:'flex', alignItems:'center', gap:9, padding:'8px 10px', borderRadius:8, fontSize:13.5, color:(item as any).active?'#B8912E':'#9A9A9A', background:(item as any).active?'rgba(184,145,46,0.16)':'transparent', fontWeight:(item as any).active?500:400, textDecoration:'none', marginBottom:2 }}>
            <span style={{ fontSize:15 }}>{item.icon}</span>{item.label}
          </Link>
        ))}
        <div style={{ marginTop:'auto', paddingTop:12, borderTop:'1px solid rgba(255,255,255,0.08)' }}>
          {!esAdmin && empresasPermitidas.length>0 && (
            <div style={{ fontSize:10, color:'#BA7517', padding:'4px 10px', background:'rgba(186,117,23,0.18)', borderRadius:6, marginBottom:6, textAlign:'center' }}>🔒 Vista restringida</div>
          )}
          <div style={{ fontSize:11, color:'#767676', marginBottom:4, padding:'0 10px', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' as const }}>{userEmail}</div>
          <button onClick={cerrarSesion} style={{ display:'flex', alignItems:'center', gap:8, width:'100%', padding:'8px 10px', borderRadius:8, fontSize:13, color:'#E24B4A', background:'transparent', border:'none', cursor:'pointer', fontFamily:'DM Sans, sans-serif' }}>
            🚪 Cerrar sesión
          </button>
        </div>
      </div>

      <div className="app-content" style={{ marginLeft:220 }}>
        <div className="app-header" style={{ height:56, background:'#161616', borderBottom:'1px solid rgba(255,255,255,0.08)', display:'flex', alignItems:'center', justifyContent:'space-between', padding:'0 28px', position:'sticky', top:0, zIndex:50 }}>
          <div style={{ display:'flex', alignItems:'center', gap:10 }}>
            <div style={{ fontSize:15, fontWeight:600 }}>Flujo de caja</div>
            {!cargando && <span style={{ fontSize:11, padding:'2px 8px', borderRadius:999, background:'rgba(29,158,117,0.16)', color:'#1D9E75', fontWeight:500 }}>🟢 Supabase</span>}
          </div>
          <div style={{ display:'flex', gap:8 }}>
            <select value={empresa} onChange={e=>{ setEmpresa(e.target.value); guardarLocal('flujo_empresa', e.target.value) }} style={sel}>
              {empresas.map(e=><option key={e.id} value={e.id}>{e.nombre_corto}</option>)}
            </select>
            <select value={semanas} onChange={e=>setSemanas(parseInt(e.target.value))} style={sel}>
              <option value={4}>4 semanas</option><option value={8}>8 semanas</option><option value={13}>3 meses</option>
            </select>
          </div>
        </div>

        <div className="app-main" style={{ padding:'24px 28px' }}>
          {faltaSQL && (
            <div style={{ background:'rgba(186,117,23,0.18)', borderRadius:10, padding:'10px 14px', fontSize:13, color:'#D8A24D', marginBottom:16 }}>
              ⚠️ Falta un paso único de configuración: ejecuta el archivo <strong>supabase-add-flujo-caja.sql</strong> en Supabase (SQL Editor). Sin eso no se pueden guardar saldos ni gastos fijos.
            </div>
          )}
          {error && <div style={{ background:'rgba(226,75,74,0.16)', borderRadius:10, padding:'10px 14px', fontSize:13, color:'#E24B4A', marginBottom:16 }}>⚠️ {error}</div>}

          {cargando ? <div style={{ textAlign:'center', padding:'3rem', color:'#767676' }}>⏳ Cargando...</div> : (
          <>
          {/* Encabezado */}
          <div style={{ marginBottom:16 }}>
            <div style={{ fontSize:20, fontWeight:700 }}>¿Me alcanza la plata? — {emp?.nombre_corto}</div>
            <div style={{ fontSize:12.5, color:'#9A9A9A' }}>Saldo del banco + ventas esperadas − pagos a proveedores − gastos fijos, semana a semana.</div>
          </div>

          {!base && (
            <div style={{ ...card, marginBottom:16, borderColor:'rgba(184,145,46,0.4)' }}>
              <div style={{ fontSize:14, fontWeight:600, marginBottom:6 }}>Paso 1: ¿cuánto hay hoy en el banco?</div>
              <div style={{ fontSize:12.5, color:'#9A9A9A', marginBottom:10 }}>Se llena solo al importar la cartola del banco en Movimientos. También puedes escribirlo aquí.</div>
            </div>
          )}

          {/* Tarjetas */}
          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))', gap:12, marginBottom:16 }}>
            {[
              { l:'Saldo estimado hoy', v: base ? fmtM(saldoHoy) : '—', d: base ? (diasDesdeSaldo>1 ? `Banco ${fmtM(base.saldo)} al ${corta(base.fecha)} (hace ${diasDesdeSaldo} días)` : `Saldo del banco al ${corta(base.fecha)}`) : 'Falta el saldo del banco', c:'#B8912E', bg:'rgba(184,145,46,0.16)' },
              { l:`Entradas esperadas (${semanas} sem.)`, v: fmtM(totEntradas), d: `Venta diaria prom. ${fmtCLP(ventaDiaria)}`, c:'#1D9E75', bg:'rgba(29,158,117,0.16)' },
              { l:`Salidas programadas (${semanas} sem.)`, v: fmtM(totSalidas), d: `${pagosEmp.length} facturas · ${fijosEmp.length} gastos fijos`, c:'#E24B4A', bg:'rgba(226,75,74,0.16)' },
              ...(cobrosEmp.length ? [{ l:'Préstamos por cobrar', v: fmtM(cobrosEmp.reduce((a,d)=>a+Number(d.saldo),0)), d: `${cobrosEmp.map(d=>d.acreedor).join(', ')}${porCobrarSinFecha ? ' · sin fecha' : ''}`, c:'#5CA6E8', bg:'rgba(55,138,221,0.14)' }] : []),
              ...(deudasEmp.length ? [{ l:'Deudas por devolver', v: fmtM(deudasEmp.reduce((a,d)=>a+Number(d.saldo),0)), d: deudaSinFecha ? `${fmtM(deudaSinFecha)} sin fecha de pago` : 'con fecha programada', c:'#5CA6E8', bg:'rgba(55,138,221,0.14)' }] : []),
              { l:'Punto más bajo', v: peor ? fmtM(peor.final) : '—', d: peor ? `Semana del ${corta(peor.ini)}` : '', c: peor && peor.final < minimo ? '#E24B4A' : '#1D9E75', bg: peor && peor.final < minimo ? 'rgba(226,75,74,0.16)' : 'rgba(29,158,117,0.16)' },
            ].map(t => (
              <div key={t.l} style={{ background:t.bg, borderRadius:12, padding:'14px 16px' }}>
                <div style={{ fontSize:11, color:t.c, fontWeight:500, opacity:0.85, marginBottom:4 }}>{t.l}</div>
                <div style={{ fontSize:22, fontWeight:700, color:t.c }}>{t.v}</div>
                <div style={{ fontSize:11, color:t.c, opacity:0.75, marginTop:2 }}>{t.d}</div>
              </div>
            ))}
          </div>

          {/* Mensaje principal */}
          {base && (
            <div style={{ borderRadius:10, padding:'12px 16px', fontSize:13.5, marginBottom:16, background: primeraBajoMin ? 'rgba(226,75,74,0.14)' : 'rgba(29,158,117,0.12)', color: primeraBajoMin ? '#F08A89' : '#4CC39A', border:`1px solid ${primeraBajoMin ? 'rgba(226,75,74,0.35)' : 'rgba(29,158,117,0.3)'}` }}>
              {primeraBajoMin
                ? <>⚠️ La semana del <strong>{corta(primeraBajoMin.ini)}</strong> el saldo bajaría a <strong>{fmtCLP(primeraBajoMin.final)}</strong>, bajo tu mínimo de {fmtCLP(minimo)}. Revisa qué pagos se pueden mover o negociar en esa semana.</>
                : <>✅ Con lo programado, el saldo se mantiene sobre tu mínimo de {fmtCLP(minimo)} las próximas {semanas} semanas.</>}
            </div>
          )}
          {base && porCobrarSinFecha > 0 && (
            <div style={{ borderRadius:10, padding:'12px 16px', fontSize:13.5, marginBottom:16, background:'rgba(55,138,221,0.10)', color:'#8CC0F0', border:'1px solid rgba(55,138,221,0.3)' }}>
              💰 Te deben <strong>{fmtCLP(porCobrarSinFecha)}</strong> sin fecha de pago ({cobrosEmp.filter(d=>!d.fecha_pago).map(d=>d.acreedor).join(', ')}). No se suman al flujo hasta que les pongas fecha; si las cobras, el saldo de cada semana subiría en ese monto.
            </div>
          )}
          {base && deudaSinFecha > 0 && (
            <div style={{ borderRadius:10, padding:'12px 16px', fontSize:13.5, marginBottom:16, background:'rgba(55,138,221,0.10)', color:'#8CC0F0', border:'1px solid rgba(55,138,221,0.3)' }}>
              🤝 Hay <strong>{fmtCLP(deudaSinFecha)}</strong> por devolver sin fecha ({deudasEmp.filter(d=>!d.fecha_pago).map(d=>d.acreedor).join(', ')}). {semanaParaDeuda
                ? <>Según la proyección, se podría devolver desde la <strong>semana del {corta(semanaParaDeuda.ini)}</strong> sin bajar de tu mínimo en las semanas siguientes.</>
                : <>Con la proyección actual no alcanza a devolverse en las próximas {semanas} semanas sin bajar de tu mínimo.</>}
            </div>
          )}

          {/* Ajustes */}
          <div style={{ ...card, marginBottom:16, display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(200px,1fr))', gap:14, alignItems:'end' }}>
            <div>
              <label style={lbl}>Saldo del banco hoy (opcional)</label>
              <div style={{ display:'flex', gap:6 }}>
                <input value={saldoManual} onChange={e=>setSaldoManual(e.target.value)} placeholder={base ? String(Math.round(base.saldo)) : 'Ej: 2500000'} style={inp} inputMode="numeric"/>
                {manual !== null && !faltaSQL && <button onClick={guardarSaldoManual} disabled={guardando} style={{ ...btnP, whiteSpace:'nowrap' as const }}>Guardar</button>}
              </div>
            </div>
            <div>
              <label style={lbl}>Saldo mínimo que quiero mantener</label>
              <input value={saldoMinimo} onChange={e=>{ setSaldoMinimo(e.target.value); guardarLocal('flujo_saldo_minimo', e.target.value) }} style={inp} inputMode="numeric"/>
            </div>
            <div>
              <label style={lbl}>Ajuste de ventas esperadas (%)</label>
              <input value={ajusteVentas} onChange={e=>{ setAjusteVentas(e.target.value); guardarLocal('flujo_ajuste_ventas', e.target.value) }} style={inp} inputMode="numeric" placeholder="0"/>
              <div style={{ fontSize:10.5, color:'#767676', marginTop:3 }}>Ej: 10 para diciembre (más ventas), -15 para un mes flojo</div>
            </div>
            <label style={{ display:'flex', gap:8, alignItems:'flex-start', fontSize:12, color:'#C9C9C9', cursor:'pointer', gridColumn:'1 / -1' }}>
              <input type="checkbox" checked={estimarCompras} onChange={e=>setEstimarCompras(e.target.checked)} style={{ marginTop:2, width:16, height:16, flexShrink:0 }}/>
              <span>Estimar compras a proveedores que aún no tienen factura (promedio {fmtCLP(compraDiaria*30)} al mes). Recomendado: sin esto el flujo se ve más optimista de lo real, porque solo conoce las facturas ya cargadas.</span>
            </label>
          </div>

          {/* Gráfico */}
          {base && (
            <div style={{ ...card, marginBottom:16 }}>
              <div style={{ display:'flex', justifyContent:'space-between', flexWrap:'wrap', gap:8, marginBottom:12 }}>
                <div style={titulo}>Saldo proyectado al cierre de cada semana</div>
                <span style={{ fontSize:11, color:'#9A9A9A' }}><span style={{ display:'inline-block', width:14, borderTop:'2px dashed #EF9F27', verticalAlign:'middle', marginRight:5 }}/>mínimo {fmtM(minimo)}</span>
              </div>
              <div style={{ overflowX:'auto' }}>
                <div style={{ position:'relative', height:alto+38, minWidth: Math.max(420, filas.length*56) }}>
                  <div style={{ position:'absolute', left:0, right:0, top:yDe(0), borderTop:'1px solid rgba(255,255,255,0.18)' }}/>
                  <div style={{ position:'absolute', left:0, right:0, top:yDe(minimo), borderTop:'2px dashed rgba(239,159,39,0.7)' }}/>
                  <div style={{ position:'absolute', inset:0, display:'flex', gap:8 }}>
                    {filas.map(f => {
                      const top = Math.min(yDe(f.final), yDe(0)), h = Math.max(Math.abs(yDe(f.final) - yDe(0)), 2)
                      const color = f.final < 0 ? '#E24B4A' : f.final < minimo ? '#EF9F27' : '#1D9E75'
                      return (
                        <div key={f.k} onClick={()=>setAbierta(f.k)} title={`Semana ${corta(f.ini)} – ${corta(f.fin)}: ${fmtCLP(f.final)}`} style={{ flex:1, position:'relative', cursor:'pointer' }}>
                          <div style={{ position:'absolute', left:'18%', right:'18%', top, height:h, background:color, borderRadius:3, opacity: abierta===f.k ? 1 : 0.85 }}/>
                          <div style={{ position:'absolute', left:0, right:0, top: f.final>=0 ? top-15 : top+h+2, textAlign:'center', fontSize:9.5, fontWeight:600, color }}>{fmtM(f.final)}</div>
                          <div style={{ position:'absolute', left:0, right:0, top:alto+20, textAlign:'center', fontSize:10, color: abierta===f.k ? '#B8912E' : '#767676' }}>{corta(f.ini)}</div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Tabla semanal */}
          <div style={{ ...card, padding:0, overflow:'hidden', marginBottom:16 }}>
            <div style={{ padding:'14px 18px', borderBottom:'1px solid rgba(255,255,255,0.08)' }}>
              <div style={titulo}>Semana a semana</div>
              <div style={{ fontSize:11.5, color:'#767676', marginTop:3 }}>Toca una semana para ver qué se paga.</div>
            </div>
            <div style={{ overflowX:'auto' }}>
              <table style={{ width:'100%', borderCollapse:'collapse', fontSize:13, minWidth:640 }}>
                <thead>
                  <tr style={{ background:'#1A1A1A' }}>
                    {['Semana','Saldo inicial','Entra (ventas)','Proveedores y otros','Gastos fijos','Saldo final'].map(h=>(
                      <th key={h} style={{ textAlign: h==='Semana' ? 'left' : 'right', padding:'9px 14px', fontWeight:500, color:'#9A9A9A', fontSize:12 }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filas.map(f => {
                    const color = f.final < 0 ? '#E24B4A' : f.final < minimo ? '#EF9F27' : '#1D9E75'
                    return (
                      <Fragment key={f.k}>
                        <tr onClick={()=>setAbierta(abierta===f.k?null:f.k)} style={{ borderTop:'1px solid rgba(255,255,255,0.06)', cursor:'pointer', background: abierta===f.k ? 'rgba(184,145,46,0.06)' : 'transparent' }}>
                          <td style={{ padding:'10px 14px', color:'#F0EFEA', whiteSpace:'nowrap' as const }}>{abierta===f.k?'▾':'▸'} {corta(f.ini)} – {corta(f.fin)}</td>
                          <td style={{ padding:'10px 14px', textAlign:'right', color:'#C9C9C9' }}>{fmtCLP(f.inicial)}</td>
                          <td style={{ padding:'10px 14px', textAlign:'right', color:'#1D9E75' }}>+{fmtCLP(f.entradas)}</td>
                          <td style={{ padding:'10px 14px', textAlign:'right', color: f.pagosProv ? '#E24B4A' : '#555' }}>{f.pagosProv ? '-'+fmtCLP(f.pagosProv) : '—'}</td>
                          <td style={{ padding:'10px 14px', textAlign:'right', color: f.fijosT ? '#E24B4A' : '#555' }}>{f.fijosT ? '-'+fmtCLP(f.fijosT) : '—'}</td>
                          <td style={{ padding:'10px 14px', textAlign:'right', fontWeight:700, color }}>{fmtCLP(f.final)}</td>
                        </tr>
                        {abierta===f.k && (
                          <tr><td colSpan={6} style={{ padding:'4px 14px 14px 34px', background:'rgba(184,145,46,0.04)' }}>
                            {f.lineas.length===0 ? <div style={{ fontSize:12, color:'#767676', padding:'6px 0' }}>Sin pagos programados esta semana.</div> : f.lineas.map((l,i)=>(
                              <div key={i} style={{ display:'flex', gap:10, alignItems:'center', fontSize:12.5, padding:'5px 0', borderBottom:'1px solid rgba(255,255,255,0.04)' }}>
                                <span style={{ width:48, color:'#9A9A9A' }}>{corta(l.fecha)}</span>
                                <span style={{ fontSize:10.5, padding:'1px 7px', borderRadius:999, background: l.tipo==='vencido'?'rgba(226,75,74,0.18)':l.tipo==='pago'?'rgba(186,117,23,0.18)':l.tipo==='estimado'?'rgba(55,138,221,0.16)':l.tipo==='deuda'?'rgba(140,110,220,0.18)':'rgba(255,255,255,0.08)', color: l.tipo==='vencido'?'#E24B4A':l.tipo==='pago'?'#D8A24D':l.tipo==='estimado'?'#5CA6E8':l.tipo==='deuda'?'#B39DF0':'#C9C9C9' }}>{l.tipo==='vencido'?'Vencido':l.tipo==='pago'?'Proveedor':l.tipo==='estimado'?'Estimado':l.tipo==='deuda'?'Deuda':'Fijo'}</span>
                                <span style={{ flex:1, color:'#E6E5E0' }}>{l.concepto}</span>
                                <span style={{ color:'#F0EFEA', fontWeight:500 }}>-{fmtCLP(l.monto)}</span>
                              </div>
                            ))}
                            <div style={{ fontSize:11.5, color:'#767676', marginTop:6 }}>Ventas estimadas: {diasEntre(f.ini, f.fin)+1} días × {fmtCLP(ventaDiaria)}</div>
                          </td></tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Deudas / préstamos recibidos */}
          <div style={{ ...card, marginBottom:16 }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:8, flexWrap:'wrap', marginBottom:12 }}>
              <div>
                <div style={titulo}>Préstamos con otras empresas</div>
                <div style={{ fontSize:11.5, color:'#767676', marginTop:3 }}>Lo que te deben (por cobrar) o lo que debes (por pagar). Con fecha, entran o salen del flujo esa semana; sin fecha, solo se muestran como pendientes.</div>
              </div>
              <button onClick={()=>{ setShowDeuda(!showDeuda); setDAcr(''); setDSaldo(''); setDFecha(''); setDTipo('por_cobrar'); setEditDeuda(null) }} style={{ ...btnSec, width:'auto' }}>{showDeuda ? 'Cerrar' : '+ Agregar préstamo'}</button>
            </div>
            {showDeuda && (
              <div style={{ display:'grid', gridTemplateColumns:'1.2fr 2fr 1fr 1fr auto', gap:8, alignItems:'end', marginBottom:12 }}>
                <div><label style={lbl}>Tipo</label>
                  <select value={dTipo} onChange={e=>setDTipo(e.target.value as any)} style={inp}><option value="por_cobrar">Me deben (por cobrar)</option><option value="por_pagar">Debo (por pagar)</option></select>
                </div>
                <div><label style={lbl}>Empresa o persona</label><input value={dAcr} onChange={e=>setDAcr(e.target.value)} placeholder="Ej: Nexo Salud" style={inp}/></div>
                <div><label style={lbl}>Monto pendiente</label><input value={dSaldo} onChange={e=>setDSaldo(e.target.value)} placeholder="1544265" style={inp} inputMode="numeric"/></div>
                <div><label style={lbl}>Fecha de pago (opcional)</label><input type="date" value={dFecha} onChange={e=>setDFecha(e.target.value)} style={inp}/></div>
                <button disabled={guardando || !dAcr || !dSaldo} onClick={async()=>{
                  const saldoN = Number(dSaldo.replace(/\D/g,''))
                  setGuardando(true)
                  try {
                    const datos = { empresa_id: empresa, acreedor: dAcr, saldo: saldoN, fecha_pago: dFecha || null, tipo: dTipo }
                    const { error } = editDeuda ? await supabase.from('flujo_deudas').update(datos).eq('id', editDeuda) : await supabase.from('flujo_deudas').insert({ ...datos, monto_original: saldoN })
                    if (error) throw error
                    setShowDeuda(false); await cargarDatos(empresasPermitidas)
                  } catch (e: any) { alertaError(e) } finally { setGuardando(false) }
                }} style={{ ...btnP, opacity: !dAcr||!dSaldo ? 0.5 : 1 }}>{editDeuda ? 'Guardar' : 'Agregar'}</button>
              </div>
            )}
            {prestamosEmp.length===0 ? (
              <div style={{ fontSize:12.5, color:'#767676', padding:'6px 0' }}>No hay préstamos pendientes.</div>
            ) : prestamosEmp.map(d=>(
              <div key={d.id} style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 0', borderTop:'1px solid rgba(255,255,255,0.05)', fontSize:13, flexWrap:'wrap' }}>
                <span style={{ fontSize:10.5, padding:'1px 7px', borderRadius:999, background: d.tipo==='por_cobrar' ? 'rgba(29,158,117,0.16)' : 'rgba(226,75,74,0.16)', color: d.tipo==='por_cobrar' ? '#1D9E75' : '#E24B4A' }}>{d.tipo==='por_cobrar' ? 'Me deben' : 'Debo'}</span>
                <span style={{ flex:1, color:'#F0EFEA', minWidth:160 }}>{d.acreedor}{d.notas && <div style={{ color:'#767676', fontSize:11.5 }}>{d.notas}</div>}</span>
                <span style={{ color:'#9A9A9A', fontSize:12 }}>{d.fecha_pago ? `${d.tipo==='por_cobrar' ? 'cobro' : 'pago'} el ${corta(d.fecha_pago)}` : 'sin fecha'}</span>
                <span style={{ fontWeight:600, color:'#F0EFEA' }}>{fmtCLP(Number(d.saldo))}</span>
                <button onClick={()=>{ setEditDeuda(d.id!); setDAcr(d.acreedor); setDSaldo(String(d.saldo)); setDFecha(d.fecha_pago||''); setDTipo(d.tipo==='por_cobrar'?'por_cobrar':'por_pagar'); setShowDeuda(true) }} style={iconBtn} title="Editar">✏️</button>
                <button onClick={async()=>{ if (!confirm(d.tipo==='por_cobrar' ? '¿Marcar este préstamo como cobrado?' : '¿Marcar este préstamo como devuelto?')) return; await supabase.from('flujo_deudas').update({ saldo: 0 }).eq('id', d.id); await cargarDatos(empresasPermitidas) }} style={iconBtn} title={d.tipo==='por_cobrar' ? 'Marcar como cobrado' : 'Marcar como devuelto'}>✔️</button>
              </div>
            ))}
          </div>

          {/* Gastos fijos */}
          <div style={{ ...card, marginBottom:16 }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:8, flexWrap:'wrap', marginBottom:12 }}>
              <div>
                <div style={titulo}>Gastos fijos mensuales</div>
                <div style={{ fontSize:11.5, color:'#767676', marginTop:3 }}>Lo que se paga todos los meses. Total: {fmtCLP(fijosEmp.reduce((a,f)=>a+Number(f.monto),0))} al mes</div>
              </div>
              <button onClick={()=>{ setShowFijos(!showFijos); limpiarForm() }} style={{ ...btnSec, width:'auto' }}>{showFijos ? 'Cerrar' : '+ Agregar gasto fijo'}</button>
            </div>

            {sugerencias.length>0 && !faltaSQL && (
              <div style={{ background:'rgba(184,145,46,0.10)', border:'1px solid rgba(184,145,46,0.3)', borderRadius:10, padding:12, marginBottom:12 }}>
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:8, flexWrap:'wrap', marginBottom:8 }}>
                  <div style={{ fontSize:12.5, color:'#D8B24D' }}>💡 Según tus últimos {mesesGasto.length} meses, estos gastos se repiten. ¿Los agrego?</div>
                  <button onClick={()=>agregarSugerencias(sugerencias)} disabled={guardando} style={btnP}>Agregar todos</button>
                </div>
                {sugerencias.map(s=>(
                  <div key={s.categoria} style={{ display:'flex', alignItems:'center', gap:10, fontSize:12.5, padding:'4px 0' }}>
                    <span style={{ flex:1, color:'#E6E5E0' }}>{s.categoria}</span>
                    <span style={{ color:'#9A9A9A' }}>día {s.dia}</span>
                    <span style={{ color:'#F0EFEA', minWidth:100, textAlign:'right' }}>{fmtCLP(s.monto)}/mes</span>
                    <button onClick={()=>agregarSugerencias([s])} disabled={guardando} style={{ ...iconBtn, color:'#B8912E', fontSize:12 }}>+ agregar</button>
                  </div>
                ))}
              </div>
            )}

            {showFijos && (
              <div style={{ display:'grid', gridTemplateColumns:'2fr 1.4fr 1fr 0.7fr auto', gap:8, alignItems:'end', marginBottom:12 }}>
                <div><label style={lbl}>Descripción</label><input value={fDesc} onChange={e=>setFDesc(e.target.value)} placeholder="Ej: Arriendo local" style={inp}/></div>
                <div><label style={lbl}>Categoría</label>
                  <select value={fCat} onChange={e=>setFCat(e.target.value)} style={inp}>{CATEGORIAS_FIJAS.filter((c,i,a)=>a.indexOf(c)===i).map(c=><option key={c}>{c}</option>)}<option>Gastos generales</option></select>
                </div>
                <div><label style={lbl}>Monto</label><input value={fMonto} onChange={e=>setFMonto(e.target.value)} placeholder="820000" style={inp} inputMode="numeric"/></div>
                <div><label style={lbl}>Día</label><input value={fDia} onChange={e=>setFDia(e.target.value)} style={inp} inputMode="numeric"/></div>
                <button disabled={guardando || !fDesc || !fMonto} onClick={async()=>{ await guardarFijo({ empresa_id:empresa, descripcion:fDesc, categoria:fCat, monto:Number(fMonto.replace(/\D/g,'')), dia_mes:Math.min(31,Math.max(1,parseInt(fDia)||1)), activo:true }, editFijo); limpiarForm(); setShowFijos(false) }} style={{ ...btnP, opacity: !fDesc||!fMonto ? 0.5 : 1 }}>{editFijo ? 'Guardar' : 'Agregar'}</button>
              </div>
            )}

            {fijosEmp.length===0 ? (
              <div style={{ fontSize:12.5, color:'#767676', padding:'6px 0' }}>Aún no hay gastos fijos. Agrega los sugeridos o créalos a mano.</div>
            ) : fijosEmp.map(f=>(
              <div key={f.id} style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 0', borderTop:'1px solid rgba(255,255,255,0.05)', fontSize:13 }}>
                <span style={{ width:54, color:'#9A9A9A', fontSize:12 }}>día {f.dia_mes}</span>
                <span style={{ flex:1, color:'#F0EFEA' }}>{f.descripcion}{f.categoria && f.categoria!==f.descripcion && <span style={{ color:'#767676', fontSize:11.5 }}> · {f.categoria}</span>}</span>
                <span style={{ fontWeight:600, color:'#F0EFEA' }}>{fmtCLP(Number(f.monto))}</span>
                <button onClick={()=>{ setEditFijo(f.id!); setFDesc(f.descripcion); setFCat(f.categoria||'Gastos generales'); setFMonto(String(f.monto)); setFDia(String(f.dia_mes)); setShowFijos(true) }} style={iconBtn} title="Editar">✏️</button>
                <button onClick={()=>borrarFijo(f.id!)} style={iconBtn} title="Quitar">🗑️</button>
              </div>
            ))}
          </div>

          {/* Cómo se calcula + conexión diaria */}
          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(280px,1fr))', gap:16 }}>
            <div style={card}>
              <div style={{ ...titulo, marginBottom:10 }}>Cómo se calcula</div>
              <ul style={{ margin:0, paddingLeft:18, fontSize:12.5, color:'#C9C9C9', lineHeight:1.7 }}>
                <li><strong>Saldo:</strong> el último saldo de la cartola importada{base ? ` (${corta(base.fecha)})` : ''}. Si es de días atrás, se estima lo ocurrido hasta hoy.</li>
                <li><strong>Ventas:</strong> promedio diario de {mesesVentas.length ? mesesVentas.map(k=>MESES[parseInt(k.slice(5))-1]).join(', ') : 'los últimos meses'}{ajusteVentas && parseFloat(ajusteVentas) ? `, ajustado ${ajusteVentas}%` : ''}.</li>
                <li><strong>Proveedores:</strong> facturas con saldo del <Link href="/calendario-pago" style={{ color:'#B8912E' }}>Calendario de pago</Link>, en su fecha de vencimiento. Las vencidas se cuentan en esta semana. Si una semana tiene menos facturas que lo que normalmente compras, se agrega la diferencia como estimado.</li>
                <li><strong>Gastos fijos:</strong> la lista de arriba, en su día de cada mes.</li>
              </ul>
            </div>
            <div style={card}>
              <div style={{ ...titulo, marginBottom:10 }}>Mantenerlo al día</div>
              <div style={{ fontSize:12.5, color:'#C9C9C9', lineHeight:1.6 }}>
                Mientras más reciente sea el saldo, más exacto es el flujo. Hoy se actualiza al <Link href="/movimientos" style={{ color:'#B8912E' }}>importar la cartola del banco</Link> en Movimientos (tal como la descargas del banco).
                <div style={{ marginTop:8, color:'#9A9A9A' }}>🔌 <strong>Próximo paso opcional:</strong> conexión diaria con el banco (por ejemplo, Fintoc) para que el saldo y los movimientos lleguen solos, sin subir archivos.</div>
              </div>
            </div>
          </div>
          </>
          )}
        </div>
      </div>
    </div>
  )
}

const sel: React.CSSProperties     = { fontSize:13, padding:'6px 10px', border:'1px solid rgba(255,255,255,0.14)', borderRadius:8, background:'#161616' }
const btnP: React.CSSProperties    = { display:'flex', alignItems:'center', justifyContent:'center', gap:6, padding:'7px 14px', borderRadius:8, border:'none', background:'#B8912E', color:'#fff', fontSize:13, fontWeight:500, cursor:'pointer' }
const btnSec: React.CSSProperties  = { display:'flex', alignItems:'center', justifyContent:'center', gap:6, padding:'7px 14px', borderRadius:8, fontSize:13, fontWeight:500, cursor:'pointer', border:'1px solid rgba(255,255,255,0.14)', background:'#161616', color:'#C9C9C9', width:'100%' }
const lbl: React.CSSProperties     = { display:'block', fontSize:12, fontWeight:500, color:'#9A9A9A', marginBottom:4 }
const inp: React.CSSProperties     = { width:'100%', padding:'8px 10px', fontSize:13, border:'1px solid rgba(255,255,255,0.16)', borderRadius:8, background:'#161616', color:'#F0EFEA', fontFamily:'DM Sans, sans-serif' }
const iconBtn: React.CSSProperties = { background:'transparent', border:'none', cursor:'pointer', padding:'4px 6px', borderRadius:6, fontSize:14 }
