'use client'
import { useState, useEffect } from 'react'
import Link from 'next/link'
import { createClient } from '@supabase/supabase-js'
import { useRouter } from 'next/navigation'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || '',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''
)

const NAV = [
  { href:'/',             label:'Dashboard',    icon:'▦', active:true },
  { href:'/movimientos',  label:'Movimientos',  icon:'↕'  },
  { href:'/flujo-caja',   label:'Flujo de caja', icon:'💧' },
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

const MESES_NOMBRE = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic']

type Empresa = { id: string; nombre_corto: string; color: string }
type Mov     = { empresa_id: string; tipo: string; monto: number; fecha: string; categoria: string; descripcion?: string }
type PagoProv = { empresa_id: string; proveedor: string; fecha_vencimiento: string; saldo: number; monto_total: number }
type CuadCaja = { empresa_id: string; fecha: string; monto_esperado: number; monto_contado: number }

const MESES_LARGO = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre']
const pad2 = (n: number) => String(n).padStart(2,'0')
const ymd  = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())}`
const nombreMes = (key: string) => { const [y,m] = key.split('-'); return `${MESES_LARGO[parseInt(m)-1]} ${y}` }
const varPct = (a: number, b: number) => b > 0 ? Math.round((a-b)/b*100) : null
const VERDES = ['#1D9E75','#5CC49B','#2E7D63','#9ADBC2','#17694F','#7FD1B0']

function fmtM(n: number) {
  const a=Math.abs(n),s=n<0?'-':''
  if(a>=1e6) return s+'$'+(Math.round(a/1e5)/10)+'M'
  if(a>=1000) return s+'$'+Math.round(a/1000)+'K'
  return s+'$'+Math.round(a)
}
function fmtCLP(n: number) {
  return (n<0?'-':'')+'$'+Math.round(Math.abs(n)).toLocaleString('es-CL')
}

export default function DashboardPage() {
  const [empresas,         setEmpresas]         = useState<Empresa[]>([])
  const [empresasPermitidas, setEmpresasPermitidas] = useState<string[]>([]) // IDs permitidos
  const [movimientos,      setMovimientos]      = useState<Mov[]>([])
  const [cargando,         setCargando]         = useState(true)
  const [empresa,          setEmpresa]          = useState('all')
  const [userEmail,        setUserEmail]        = useState('')
  const [esAdmin,          setEsAdmin]          = useState(false)
  const [pagos,            setPagos]            = useState<PagoProv[]>([])
  const [cuadraturas,      setCuadraturas]      = useState<CuadCaja[]>([])
  const [mesSel,           setMesSel]           = useState('')
  const router = useRouter()

  const hoy        = new Date()
  const mesActual  = hoy.getMonth() + 1
  const anioActual = hoy.getFullYear()

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session) { router.push('/login'); return }
      
      const email = session.user.email || ''
      setUserEmail(email)

      // Buscar permisos del usuario en usuarios_plataforma
      const { data: perfil } = await supabase
        .from('usuarios_plataforma')
        .select('rol, empresas_permitidas, modulos_permitidos')
        .eq('email', email)
        .single()
      if (perfil?.modulos_permitidos && perfil.modulos_permitidos.length > 0 && !perfil.modulos_permitidos.includes('/')) {
        router.push(perfil.modulos_permitidos[0]); return
      }

      let empPermitidas: string[] = []
      
      if (perfil) {
        const rol = perfil.rol
        const empsPerms = perfil.empresas_permitidas || []
        
        // Admin o sin restricción → ve todo
        if (rol === 'admin' || empsPerms.length === 0) {
          setEsAdmin(true)
          empPermitidas = [] // vacío = todas
        } else {
          setEsAdmin(false)
          empPermitidas = empsPerms
          setEmpresasPermitidas(empsPerms)
        }
      } else {
        // Si no está en usuarios_plataforma, verificar si es el dueño (admin)
        setEsAdmin(true)
        empPermitidas = []
      }

      await cargarDatos(empPermitidas)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) router.push('/login')
    })
    return () => subscription.unsubscribe()
  }, [])

  async function cargarDatos(empPermitidas: string[]) {
    setCargando(true)
    try {
      // Cargar empresas filtradas
      let queryEmps = supabase.from('empresas').select('id,nombre_corto,color').eq('activa', true)
      
      if (empPermitidas.length > 0) {
        queryEmps = queryEmps.in('id', empPermitidas)
      }
      
      const { data: emps } = await queryEmps.order('nombre_corto')

      // Movimientos de los últimos 24 meses (paginado: Supabase entrega máx. 1000 filas por consulta)
      const desde = new Date(); desde.setMonth(desde.getMonth() - 24); desde.setDate(1)
      const movs: Mov[] = []
      for (let off = 0; off < 20000; off += 1000) {
        let q = supabase.from('movimientos').select('empresa_id,tipo,monto,fecha,categoria,descripcion')
          .gte('fecha', ymd(desde)).order('fecha', { ascending: false }).range(off, off + 999)
        if (empPermitidas.length > 0) q = q.in('empresa_id', empPermitidas)
        const { data, error } = await q
        if (error) throw error
        movs.push(...((data || []) as Mov[]))
        if (!data || data.length < 1000) break
      }

      setEmpresas(emps || [])
      setMovimientos(movs)

      // Pagos a proveedores y cuadraturas de caja (si fallan, el resto del dashboard sigue funcionando)
      try {
        let qp = supabase.from('pagos_proveedores').select('empresa_id,proveedor,fecha_vencimiento,saldo,monto_total').gt('saldo', 0).limit(1000)
        if (empPermitidas.length > 0) qp = qp.in('empresa_id', empPermitidas)
        const { data: pg } = await qp
        setPagos((pg || []) as PagoProv[])
      } catch (e) { console.error(e) }
      try {
        let qc = supabase.from('cuadraturas_caja').select('empresa_id,fecha,monto_esperado,monto_contado').order('fecha', { ascending: false }).limit(200)
        if (empPermitidas.length > 0) qc = qc.in('empresa_id', empPermitidas)
        const { data: cc } = await qc
        setCuadraturas((cc || []) as CuadCaja[])
      } catch (e) { console.error(e) }
    } catch(e) { console.error(e) }
    finally { setCargando(false) }
  }

  async function cerrarSesion() {
    await supabase.auth.signOut()
    router.push('/login')
  }

  // ── Alcance según selector de empresa ─────────────────────────
  const scope = movimientos.filter(m => empresa === 'all' || m.empresa_id === empresa)
  const hoyStr = ymd(hoy)

  // Mes a mostrar: el elegido o el último con datos
  const mesesConDatos = Array.from(new Set(scope.map(m => m.fecha.slice(0,7)))).sort()
  const mesDefault = mesesConDatos[mesesConDatos.length-1] || `${anioActual}-${pad2(mesActual)}`
  const mesVista = mesSel && mesesConDatos.includes(mesSel) ? mesSel : mesDefault
  const [yV, mV] = mesVista.split('-').map(Number)
  const prevD = new Date(yV, mV-2, 1)
  const mesPrev = `${prevD.getFullYear()}-${pad2(prevD.getMonth()+1)}`

  const sumar = (filtro: (m: Mov) => boolean, tipo: string) => scope.filter(m => m.tipo===tipo && filtro(m)).reduce((a,m)=>a+m.monto,0)
  const enMes = (key: string) => (m: Mov) => m.fecha.slice(0,7) === key
  const ingMes  = sumar(enMes(mesVista), 'ingreso'), gasMes  = sumar(enMes(mesVista), 'gasto')
  const ingPrev = sumar(enMes(mesPrev),  'ingreso'), gasPrev = sumar(enMes(mesPrev),  'gasto')
  const utilMes = ingMes - gasMes, utilPrev = ingPrev - gasPrev
  const margenMes = ingMes > 0 ? Math.round(utilMes/ingMes*100) : 0
  const enAnio = (m: Mov) => m.fecha.slice(0,4) === String(yV) && m.fecha.slice(0,7) <= mesVista
  const ingYTD = sumar(enAnio, 'ingreso'), gasYTD = sumar(enAnio, 'gasto')
  const utilYTD = ingYTD - gasYTD
  const margenYTD = ingYTD > 0 ? Math.round(utilYTD/ingYTD*100) : 0

  // Serie de 12 meses terminando en el mes visto
  const serie12 = Array.from({ length: 12 }, (_, k) => {
    const d = new Date(yV, mV-12+k, 1)
    const key = `${d.getFullYear()}-${pad2(d.getMonth()+1)}`
    return { key, ing: sumar(enMes(key),'ingreso'), gas: sumar(enMes(key),'gasto') }
  })
  const maxBar = Math.max(...serie12.map(v => Math.max(v.ing, v.gas)), 1)

  // Gastos e ingresos por categoría
  const porCategoria = (key: string, tipo: string) => {
    const r: Record<string, number> = {}
    scope.filter(m => m.tipo===tipo && m.fecha.slice(0,7)===key).forEach(m => { const c = m.categoria || 'Sin categoría'; r[c] = (r[c]||0) + m.monto })
    return r
  }
  const gCatMes = porCategoria(mesVista,'gasto'), gCatPrev = porCategoria(mesPrev,'gasto')
  const gastosCat = Object.entries(gCatMes).sort((a,b)=>b[1]-a[1]).slice(0,8)
  const iCatMes = porCategoria(mesVista,'ingreso')
  const ingresosCat = Object.entries(iCatMes).sort((a,b)=>b[1]-a[1]).slice(0,6)

  // Resultado por empresa en el mes visto
  const rankingEmpresas = empresas.map(emp => {
    const movEmp = movimientos.filter(m => m.empresa_id===emp.id)
    const ing = movEmp.filter(m=>m.tipo==='ingreso' && m.fecha.slice(0,7)===mesVista).reduce((a,m)=>a+m.monto,0)
    const gas = movEmp.filter(m=>m.tipo==='gasto'   && m.fecha.slice(0,7)===mesVista).reduce((a,m)=>a+m.monto,0)
    const ingA = movEmp.filter(m=>m.tipo==='ingreso' && enAnio(m)).reduce((a,m)=>a+m.monto,0)
    const gasA = movEmp.filter(m=>m.tipo==='gasto'   && enAnio(m)).reduce((a,m)=>a+m.monto,0)
    const util = ing - gas
    return { ...emp, ing, gas, util, mg: ing>0 ? Math.round(util/ing*100) : 0, utilA: ingA - gasA }
  }).filter(e => e.ing || e.gas || e.utilA).sort((a,b)=>b.util-a.util)
  const maxUtilAbs = Math.max(...rankingEmpresas.map(e=>Math.abs(e.util)), 1)

  // Pagos a proveedores
  const en7 = ymd(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()+7))
  const pagosScope = pagos.filter(p => p.saldo > 0 && (empresa==='all' || p.empresa_id===empresa))
  const porPagar   = pagosScope.reduce((a,p)=>a+p.saldo,0)
  const vencidos   = pagosScope.filter(p => p.fecha_vencimiento < hoyStr)
  const montoVencido = vencidos.reduce((a,p)=>a+p.saldo,0)
  const prox7      = pagosScope.filter(p => p.fecha_vencimiento >= hoyStr && p.fecha_vencimiento <= en7)
  const montoProx7 = prox7.reduce((a,p)=>a+p.saldo,0)
  const agrupProx: Record<string, { fecha:string; proveedor:string; monto:number; n:number }> = {}
  pagosScope.filter(p => p.fecha_vencimiento >= hoyStr).forEach(p => {
    const k = p.fecha_vencimiento + '|' + p.proveedor
    const x = agrupProx[k] ||= { fecha:p.fecha_vencimiento, proveedor:p.proveedor.replace(/\s*\[\s*\]\s*$/,''), monto:0, n:0 }
    x.monto += p.saldo; x.n++
  })
  const proximosPagos = Object.values(agrupProx).sort((a,b)=>a.fecha.localeCompare(b.fecha) || b.monto-a.monto).slice(0,5)

  // Caja
  const cajaScope = cuadraturas.filter(c => empresa==='all' || c.empresa_id===empresa)
  const ultimaCaja = cajaScope[0]
  const difUltima  = ultimaCaja ? ultimaCaja.monto_contado - ultimaCaja.monto_esperado : 0
  const mesHoyKey  = `${anioActual}-${pad2(mesActual)}`
  const cajaMes    = cajaScope.filter(c => c.fecha.slice(0,7) === mesHoyKey)
  const diasSinCaja = ultimaCaja ? Math.round((new Date(hoyStr+'T00:00:00').getTime() - new Date(ultimaCaja.fecha+'T00:00:00').getTime())/86400000) : null

  // Avisos automáticos
  const avisos: { nivel:'rojo'|'ambar'|'verde'; texto:string; href:string }[] = []
  if (vencidos.length) avisos.push({ nivel:'rojo', texto:`${vencidos.length} documento(s) de proveedores vencidos por ${fmtCLP(montoVencido)}`, href:'/calendario-pago' })
  if (prox7.length) avisos.push({ nivel:'ambar', texto:`${prox7.length} pago(s) vencen en los próximos 7 días: ${fmtCLP(montoProx7)}`, href:'/calendario-pago' })
  if (ingMes > 0 && utilMes < 0) avisos.push({ nivel:'rojo', texto:`${nombreMes(mesVista)} cerró con pérdida de ${fmtCLP(Math.abs(utilMes))}`, href:'/movimientos' })
  gastosCat.forEach(([cat, val]) => {
    const antes = gCatPrev[cat] || 0
    const v = varPct(val, antes)
    if (v !== null && v >= 30 && val - antes >= 200000) avisos.push({ nivel:'ambar', texto:`Gasto en ${cat} subió ${v}% vs ${MESES_LARGO[prevD.getMonth()].toLowerCase()} (+${fmtCLP(val-antes)})`, href:'/movimientos' })
  })
  if (diasSinCaja === null) avisos.push({ nivel:'ambar', texto:'Aún no hay cuadraturas de caja registradas', href:'/caja' })
  else if (diasSinCaja > 4) avisos.push({ nivel:'ambar', texto:`Han pasado ${diasSinCaja} días desde la última cuadratura de caja`, href:'/caja' })
  if (ultimaCaja && difUltima !== 0) avisos.push({ nivel: difUltima<0?'rojo':'ambar', texto:`Última cuadratura (${ultimaCaja.fecha}) con ${difUltima<0?'faltante':'sobrante'} de ${fmtCLP(Math.abs(difUltima))}`, href:'/caja' })
  if (avisos.length === 0) avisos.push({ nivel:'verde', texto:'Todo en orden: sin pagos vencidos ni alertas pendientes', href:'/' })

  const ultimos  = scope.slice(0,6)

  const empColor  = (id: string) => empresas.find(e=>e.id===id)?.color || '#888780'
  const empNombre = (id: string) => empresas.find(e=>e.id===id)?.nombre_corto || id

  return (
    <div style={{ minHeight:'100vh', background:'#0B0B0C', fontFamily:'DM Sans, sans-serif' }}>

      {/* Sidebar */}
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
        {/* Usuario y logout */}
        <div style={{ marginTop:'auto', paddingTop:12, borderTop:'1px solid rgba(255,255,255,0.08)' }}>
          {!esAdmin && empresasPermitidas.length > 0 && (
            <div style={{ fontSize:10, color:'#BA7517', padding:'4px 10px', background:'rgba(186,117,23,0.18)', borderRadius:6, marginBottom:8, textAlign:'center' }}>
              🔒 Acceso restringido
            </div>
          )}
          <div style={{ fontSize:11, color:'#767676', marginBottom:4, padding:'0 10px', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' as const }}>
            {userEmail}
          </div>
          <button onClick={cerrarSesion} style={{ display:'flex', alignItems:'center', gap:8, width:'100%', padding:'8px 10px', borderRadius:8, fontSize:13, color:'#E24B4A', background:'transparent', border:'none', cursor:'pointer', fontFamily:'DM Sans, sans-serif' }}>
            🚪 Cerrar sesión
          </button>
        </div>
      </div>

      {/* Contenido */}
      <div className="app-content" style={{ marginLeft:220 }}>
        {/* Header */}
        <div className="app-header" style={{ height:56, background:'#161616', borderBottom:'1px solid rgba(255,255,255,0.08)', display:'flex', alignItems:'center', justifyContent:'space-between', padding:'0 28px', position:'sticky', top:0, zIndex:50 }}>
          <div style={{ display:'flex', alignItems:'center', gap:10 }}>
            <div style={{ fontSize:15, fontWeight:600 }}>Dashboard</div>
            {!cargando && <span style={{ fontSize:11, padding:'2px 8px', borderRadius:999, background:'rgba(29,158,117,0.16)', color:'#1D9E75', fontWeight:500 }}>🟢 Datos reales</span>}
            {!esAdmin && empresasPermitidas.length > 0 && (
              <span style={{ fontSize:11, padding:'2px 8px', borderRadius:999, background:'rgba(186,117,23,0.18)', color:'#BA7517', fontWeight:500 }}>
                🔒 Vista restringida
              </span>
            )}
          </div>
          <div style={{ display:'flex', gap:8 }}>
            <select value={empresa} onChange={e=>setEmpresa(e.target.value)} style={{ fontSize:13, padding:'6px 10px', border:'1px solid rgba(255,255,255,0.14)', borderRadius:8, background:'#161616' }}>
              <option value="all">{esAdmin || empresasPermitidas.length===0 ? 'Grupo completo' : 'Mis empresas'}</option>
              {empresas.map(e=><option key={e.id} value={e.id}>{e.nombre_corto}</option>)}
            </select>
          </div>
        </div>

        <div className="app-main" style={{ padding:'24px 28px' }}>
          {/* Período */}
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, flexWrap:'wrap', marginBottom:16 }}>
            <div>
              <div style={{ fontSize:20, fontWeight:700 }}>Resumen de {nombreMes(mesVista)}</div>
              <div style={{ fontSize:12, color:'#9A9A9A' }}>Comparado con {nombreMes(mesPrev).toLowerCase()} · acumulado {yV} hasta este mes</div>
            </div>
            <select value={mesVista} onChange={e=>setMesSel(e.target.value)} style={{ fontSize:13, padding:'6px 10px', border:'1px solid rgba(255,255,255,0.14)', borderRadius:8, background:'#161616' }}>
              {[...mesesConDatos].reverse().map(k => <option key={k} value={k}>{nombreMes(k)}</option>)}
              {mesesConDatos.length===0 && <option value={mesVista}>{nombreMes(mesVista)}</option>}
            </select>
          </div>

          {/* Métricas */}
          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(170px,1fr))', gap:12, marginBottom:16 }}>
            {(() => {
              const vI = varPct(ingMes, ingPrev), vG = varPct(gasMes, gasPrev)
              const flecha = (v: number|null) => v===null ? 'sin mes anterior' : `${v>=0?'▲':'▼'} ${Math.abs(v)}% vs mes anterior`
              const tarjetas: { label:string; value:string; delta:string; color:string; bg:string; href?:string }[] = [
                { label:'Ingresos del mes', value:fmtM(ingMes), delta:flecha(vI), color:'#1D9E75', bg:'rgba(29,158,117,0.16)' },
                { label:'Gastos del mes',   value:fmtM(gasMes), delta:flecha(vG), color:'#E24B4A', bg:'rgba(226,75,74,0.16)' },
                { label:'Utilidad del mes', value:fmtM(utilMes), delta:`Margen ${margenMes}% · antes ${fmtM(utilPrev)}`, color:utilMes>=0?'#1D9E75':'#E24B4A', bg:utilMes>=0?'rgba(29,158,117,0.16)':'rgba(226,75,74,0.16)' },
                { label:`Utilidad acumulada ${yV}`, value:fmtM(utilYTD), delta:`Margen ${margenYTD}% · ingresos ${fmtM(ingYTD)}`, color:'#B8912E', bg:'rgba(184,145,46,0.16)' },
                { label:'Por pagar a proveedores', value:fmtM(porPagar), delta: montoVencido>0 ? `Vencido ${fmtM(montoVencido)}` : `Próx. 7 días ${fmtM(montoProx7)}`, color: montoVencido>0?'#E24B4A':'#BA7517', bg: montoVencido>0?'rgba(226,75,74,0.16)':'rgba(186,117,23,0.18)', href:'/calendario-pago' },
                { label:'Caja', value: ultimaCaja ? (difUltima===0 ? 'Cuadrada' : `${difUltima<0?'-':'+'}${fmtM(Math.abs(difUltima))}`) : '—', delta: ultimaCaja ? `Última: ${ultimaCaja.fecha} · ${cajaMes.length} en el mes` : 'sin cuadraturas', color: !ultimaCaja||difUltima===0?'#1D9E75':difUltima<0?'#E24B4A':'#D8B24D', bg: !ultimaCaja||difUltima===0?'rgba(29,158,117,0.16)':difUltima<0?'rgba(226,75,74,0.16)':'rgba(184,145,46,0.16)', href:'/caja' },
              ]
              return tarjetas
            })().map(m=>{
              const card = (
                <div style={{ background:m.bg, borderRadius:12, padding:'14px 16px', height:'100%' }}>
                  <div style={{ fontSize:11, color:m.color, fontWeight:500, marginBottom:4, opacity:0.85 }}>{m.label}</div>
                  <div style={{ fontSize:22, fontWeight:700, color:m.color }}>{cargando?'—':m.value}</div>
                  <div style={{ fontSize:11, color:m.color, opacity:0.75, marginTop:2 }}>{cargando?'':m.delta}</div>
                </div>
              )
              return m.href ? <Link key={m.label} href={m.href} style={{ textDecoration:'none' }}>{card}</Link> : <div key={m.label}>{card}</div>
            })}
          </div>

          <div style={{ display:'grid', gridTemplateColumns:'minmax(0,1fr) minmax(0,1.4fr)', gap:16, marginBottom:16 }}>
            {/* Atención */}
            <div style={{ background:'#161616', border:'1px solid rgba(255,255,255,0.08)', borderRadius:14, padding:20 }}>
              <div style={{ fontSize:12, fontWeight:600, color:'#9A9A9A', textTransform:'uppercase', letterSpacing:'0.06em', marginBottom:12 }}>Requiere atención</div>
              {cargando ? <div style={{ color:'#767676', fontSize:13 }}>Cargando...</div> : avisos.slice(0,6).map((a,i)=>{
                const c = a.nivel==='rojo' ? '#E24B4A' : a.nivel==='ambar' ? '#EF9F27' : '#1D9E75'
                return (
                  <Link key={i} href={a.href} style={{ display:'flex', gap:8, alignItems:'flex-start', padding:'7px 0', borderBottom:'1px solid rgba(255,255,255,0.05)', textDecoration:'none' }}>
                    <span style={{ width:8, height:8, borderRadius:'50%', background:c, flexShrink:0, marginTop:5 }}/>
                    <span style={{ fontSize:12.5, color:'#E6E5E0', lineHeight:1.4 }}>{a.texto}</span>
                  </Link>
                )
              })}
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', margin:'16px 0 8px' }}>
                <div style={{ fontSize:11, fontWeight:600, color:'#767676', textTransform:'uppercase', letterSpacing:'0.06em' }}>Próximos pagos</div>
                <Link href="/calendario-pago" style={{ fontSize:12, color:'#B8912E', textDecoration:'none' }}>Calendario →</Link>
              </div>
              {proximosPagos.length===0 ? (
                <div style={{ fontSize:12, color:'#767676' }}>Sin pagos pendientes por vencer</div>
              ) : proximosPagos.map((p,i)=>(
                <div key={i} style={{ display:'flex', alignItems:'center', gap:10, padding:'6px 0' }}>
                  <span style={{ fontSize:11, color: p.fecha<=en7 ? '#EF9F27' : '#9A9A9A', width:44, flexShrink:0 }}>{p.fecha.slice(8,10)}/{p.fecha.slice(5,7)}</span>
                  <span style={{ flex:1, minWidth:0, fontSize:12, color:'#E6E5E0', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' as const }}>{p.proveedor}{p.n>1?` · ${p.n} doc.`:''}</span>
                  <span style={{ fontSize:12, fontWeight:600, color:'#F0EFEA' }}>{fmtCLP(p.monto)}</span>
                </div>
              ))}
            </div>

            {/* Gráfico 12 meses */}
            <div style={{ background:'#161616', border:'1px solid rgba(255,255,255,0.08)', borderRadius:14, padding:20 }}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:8, marginBottom:12 }}>
                <div style={{ fontSize:12, fontWeight:600, color:'#9A9A9A', textTransform:'uppercase', letterSpacing:'0.06em' }}>Ingresos vs gastos — 12 meses</div>
                <div style={{ display:'flex', gap:10 }}>
                  {[{l:'Ingresos',c:'#1D9E75'},{l:'Gastos',c:'#E24B4A'}].map(e=>(
                    <span key={e.l} style={{ display:'flex', alignItems:'center', gap:5, fontSize:11, color:'#9A9A9A' }}>
                      <span style={{ width:10, height:10, borderRadius:2, background:e.c, display:'inline-block' }}/>{e.l}
                    </span>
                  ))}
                </div>
              </div>
              {cargando ? (
                <div style={{ height:180, display:'flex', alignItems:'center', justifyContent:'center', color:'#767676' }}>Cargando...</div>
              ) : (
                <div style={{ overflowX:'auto' }}>
                  <div style={{ display:'flex', alignItems:'flex-end', gap:6, minWidth:520 }}>
                    {serie12.map(v=>{
                      const [y,m] = v.key.split('-')
                      const neto = v.ing - v.gas
                      const activo = v.key===mesVista
                      const conDatos = v.ing>0 || v.gas>0
                      return (
                        <div key={v.key} onClick={()=>{ if (conDatos) setMesSel(v.key) }} title={`${nombreMes(v.key)}\nIngresos ${fmtCLP(v.ing)}\nGastos ${fmtCLP(v.gas)}\nResultado ${fmtCLP(neto)}`}
                          style={{ flex:1, display:'flex', flexDirection:'column', alignItems:'center', gap:3, cursor:conDatos?'pointer':'default', borderRadius:6, padding:'4px 2px', background:activo?'rgba(184,145,46,0.12)':'transparent' }}>
                          <div style={{ fontSize:9, color:!conDatos?'#555':neto>=0?'#1D9E75':'#E24B4A', fontWeight:600, whiteSpace:'nowrap' as const }}>{conDatos?fmtM(neto):'—'}</div>
                          <div style={{ width:'100%', display:'flex', gap:2, alignItems:'flex-end', height:140 }}>
                            <div style={{ flex:1, height:Math.max(Math.round(v.ing/maxBar*140),2), background:'#1D9E75', borderRadius:'2px 2px 0 0', opacity:activo?1:0.75 }}/>
                            <div style={{ flex:1, height:Math.max(Math.round(v.gas/maxBar*140),2), background:'#E24B4A', borderRadius:'2px 2px 0 0', opacity:activo?1:0.75 }}/>
                          </div>
                          <div style={{ fontSize:9, color:activo?'#B8912E':'#767676', fontWeight:activo?700:400 }}>{MESES_NOMBRE[parseInt(m)-1]} {y.slice(2)}</div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
              <div style={{ fontSize:11, color:'#767676', marginTop:8 }}>Toca un mes para ver su resumen.</div>
            </div>
          </div>

          <div style={{ display:'grid', gridTemplateColumns:'minmax(0,1.2fr) minmax(0,1fr)', gap:16, marginBottom:16 }}>
            {/* Gastos por categoría */}
            <div style={{ background:'#161616', border:'1px solid rgba(255,255,255,0.08)', borderRadius:14, padding:20 }}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'baseline', marginBottom:14 }}>
                <div style={{ fontSize:12, fontWeight:600, color:'#9A9A9A', textTransform:'uppercase', letterSpacing:'0.06em' }}>¿En qué se gastó?</div>
                <span style={{ fontSize:12, color:'#E24B4A', fontWeight:600 }}>{fmtCLP(gasMes)}</span>
              </div>
              {gastosCat.length===0 ? <div style={{ color:'#767676', fontSize:13 }}>Sin gastos este mes</div> : gastosCat.map(([cat,val])=>{
                const pct = gasMes>0 ? Math.round(val/gasMes*100) : 0
                const v = varPct(val, gCatPrev[cat]||0)
                return (
                  <div key={cat} style={{ marginBottom:10 }}>
                    <div style={{ display:'flex', justifyContent:'space-between', gap:8, fontSize:12, marginBottom:4 }}>
                      <span style={{ color:'#C9C9C9', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' as const }}>{cat} <span style={{ color:'#767676' }}>· {pct}%</span></span>
                      <span style={{ whiteSpace:'nowrap' as const }}>
                        {v!==null && <span style={{ fontSize:10.5, color:v>0?'#E24B4A':'#1D9E75', marginRight:8 }}>{v>0?'▲':'▼'}{Math.abs(v)}%</span>}
                        <span style={{ color:'#F0EFEA', fontWeight:500 }}>{fmtCLP(val)}</span>
                      </span>
                    </div>
                    <div style={{ height:5, background:'#1F1F1F', borderRadius:3, overflow:'hidden' }}>
                      <div style={{ height:'100%', width:`${pct}%`, background:'#E24B4A', borderRadius:3 }}/>
                    </div>
                  </div>
                )
              })}
              <div style={{ fontSize:11, color:'#767676', marginTop:6 }}>▲▼ variación vs mes anterior</div>
            </div>

            {/* Ingresos por categoría + empresas */}
            <div style={{ background:'#161616', border:'1px solid rgba(255,255,255,0.08)', borderRadius:14, padding:20 }}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'baseline', marginBottom:14 }}>
                <div style={{ fontSize:12, fontWeight:600, color:'#9A9A9A', textTransform:'uppercase', letterSpacing:'0.06em' }}>¿De dónde vinieron los ingresos?</div>
                <span style={{ fontSize:12, color:'#1D9E75', fontWeight:600 }}>{fmtCLP(ingMes)}</span>
              </div>
              {ingresosCat.length===0 ? <div style={{ color:'#767676', fontSize:13 }}>Sin ingresos este mes</div> : (
                <>
                  <div style={{ display:'flex', height:10, borderRadius:5, overflow:'hidden', marginBottom:10, gap:2 }}>
                    {ingresosCat.map(([cat,val],k)=>(
                      <div key={cat} title={`${cat}: ${fmtCLP(val)}`} style={{ width:`${ingMes>0?val/ingMes*100:0}%`, background:VERDES[k%VERDES.length] }}/>
                    ))}
                  </div>
                  {ingresosCat.map(([cat,val],k)=>(
                    <div key={cat} style={{ display:'flex', alignItems:'center', gap:8, fontSize:12, padding:'3px 0' }}>
                      <span style={{ width:9, height:9, borderRadius:2, background:VERDES[k%VERDES.length], flexShrink:0 }}/>
                      <span style={{ flex:1, color:'#C9C9C9' }}>{cat}</span>
                      <span style={{ color:'#767676' }}>{ingMes>0?Math.round(val/ingMes*100):0}%</span>
                      <span style={{ color:'#F0EFEA', fontWeight:500, minWidth:90, textAlign:'right' }}>{fmtCLP(val)}</span>
                    </div>
                  ))}
                </>
              )}

              {empresa==='all' && rankingEmpresas.length>1 && (
                <div style={{ borderTop:'1px solid rgba(255,255,255,0.08)', paddingTop:14, marginTop:14 }}>
                  <div style={{ fontSize:11, fontWeight:600, color:'#767676', textTransform:'uppercase', letterSpacing:'0.06em', marginBottom:10 }}>Resultado por empresa</div>
                  {rankingEmpresas.map(e=>(
                    <div key={e.id} style={{ marginBottom:10 }}>
                      <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:4, fontSize:12 }}>
                        <span style={{ width:9, height:9, borderRadius:'50%', background:e.color, flexShrink:0 }}/>
                        <span style={{ flex:1, color:'#F0EFEA', fontWeight:500 }}>{e.nombre_corto}</span>
                        <span style={{ color:'#9A9A9A' }}>Margen {e.mg}% · año {fmtM(e.utilA)}</span>
                        <span style={{ fontWeight:700, color:e.util>=0?'#1D9E75':'#E24B4A' }}>{fmtM(e.util)}</span>
                      </div>
                      <div style={{ height:5, background:'#1F1F1F', borderRadius:3, overflow:'hidden', marginLeft:17 }}>
                        <div style={{ height:'100%', width:`${Math.round(Math.abs(e.util)/maxUtilAbs*100)}%`, background:e.util>=0?e.color:'#E24B4A', borderRadius:3 }}/>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Últimos movimientos */}
          <div style={{ background:'#161616', border:'1px solid rgba(255,255,255,0.08)', borderRadius:14, padding:20, marginBottom:16 }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:14 }}>
              <div style={{ fontSize:12, fontWeight:600, color:'#9A9A9A', textTransform:'uppercase', letterSpacing:'0.06em' }}>Últimos movimientos</div>
              <Link href="/movimientos" style={{ fontSize:12, color:'#B8912E', textDecoration:'none' }}>Ver todos →</Link>
            </div>
            {ultimos.length === 0 ? (
              <div style={{ textAlign:'center', padding:'1rem', color:'#767676', fontSize:13 }}>Sin movimientos</div>
            ) : ultimos.map((m,i)=>(
              <div key={i} style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 0', borderBottom:i<ultimos.length-1?'1px solid rgba(255,255,255,0.05)':'none' }}>
                <div style={{ width:28, height:28, borderRadius:8, background:m.tipo==='ingreso'?'rgba(29,158,117,0.16)':'rgba(226,75,74,0.16)', display:'flex', alignItems:'center', justifyContent:'center', fontSize:12, flexShrink:0 }}>
                  {m.tipo==='ingreso'?'↑':'↓'}
                </div>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontSize:12, fontWeight:500, color:'#F0EFEA', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' as const }}>{m.descripcion || m.categoria}</div>
                  <div style={{ fontSize:10, color:'#767676' }}>{empNombre(m.empresa_id)} · {m.fecha}</div>
                </div>
                <span style={{ fontSize:12, fontWeight:600, color:m.tipo==='ingreso'?'#1D9E75':'#E24B4A', flexShrink:0 }}>
                  {m.tipo==='ingreso'?'+':'-'}{fmtM(m.monto)}
                </span>
              </div>
            ))}
          </div>

          {/* Acceso rápido */}
          <div style={{ background:'#161616', border:'1px solid rgba(255,255,255,0.08)', borderRadius:14, padding:20 }}>
            <div style={{ fontSize:12, fontWeight:600, color:'#9A9A9A', textTransform:'uppercase', letterSpacing:'0.06em', marginBottom:14 }}>Acceso rápido</div>
            <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(100px,1fr))', gap:8 }}>
              {[
                { href:'/movimientos',  icon:'↕',  label:'Movimientos'  },
                { href:'/flujo-caja',   icon:'💧', label:'Flujo de caja' },
                { href:'/caja',         icon:'💵', label:'Caja'         },
                { href:'/calendario-pago', icon:'🗓️', label:'Calendario de pago' },
                { href:'/tributario',   icon:'🧾', label:'Documentos'   },
                { href:'/bancos',       icon:'🏦', label:'Bancos'       },
                { href:'/estados',      icon:'📑', label:'Est. Financ.' },
                { href:'/reportes',     icon:'📄', label:'Reportes'     },
                { href:'/proyecciones', icon:'📈', label:'Proyecciones' },
                { href:'/kpis',         icon:'📊', label:'KPIs'         },
                { href:'/ia',           icon:'🧠', label:'IA'           },
                { href:'/alertas',      icon:'🔔', label:'Alertas'      },
              ].map(m=>(
                <Link key={m.href} href={m.href} style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:6, padding:'14px 8px', borderRadius:10, border:'1px solid rgba(255,255,255,0.08)', background:'#1A1A1A', textDecoration:'none' }}>
                  <span style={{ fontSize:22 }}>{m.icon}</span>
                  <span style={{ fontSize:12, fontWeight:500, color:'#C9C9C9', textAlign:'center' }}>{m.label}</span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
