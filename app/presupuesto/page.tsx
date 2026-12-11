'use client'
import { useRouter } from 'next/navigation'
import { useState, useEffect } from 'react'
import Link from 'next/link'
import { createClient } from '@supabase/supabase-js'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || '',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''
)

// ── Tipos ──────────────────────────────────────────────────────
type Categoria = {
  id: string
  empresa_id: string
  anio: number
  nombre: string
  tipo: 'ingreso' | 'gasto'
  color: string
  meta_anual: number
  dist: number[] // 12 porcentajes que suman 100
}
type Empresa = { id: string; nombre_corto: string; color: string }
type Movimiento = { empresa_id: string; tipo: string; categoria: string; monto: number; fecha: string }

const CATEGORIAS_INGRESO = ['Ventas contado','Ventas tarjeta (TUU)','Ventas crédito','Ventas débito','Transferencias recibidas','Otros ingresos']
const CATEGORIAS_GASTO   = ['Proveedores','Remuneraciones','Leyes sociales','Arriendos pagados','Impuestos','Tarjeta de crédito','Préstamos','Boletas de honorarios','Asesoría contable','Mantención','Comisión TUU','Controlfarma software','Seguridad','Agua Antofagasta','Servicios básicos','Gastos generales']
const MESES = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic']

const NAV = [
  { href:'/',             label:'Dashboard',    icon:'▦'  },
  { href:'/movimientos',  label:'Movimientos',  icon:'↕'  },
  { href:'/flujo-caja',   label:'Flujo de caja', icon:'💧' },
  { href:'/caja',           label:'Caja',         icon:'💵' },
  { href:'/calendario-pago', label:'Calendario de pago', icon:'🗓️' },
  { href:'/presupuesto',  label:'Presupuesto',  icon:'🎯', active:true },
  { href:'/alertas',      label:'Alertas',      icon:'🔔' },
  { href:'/reportes',     label:'Reportes',     icon:'📄' },
  { href:'/bancos',       label:'Bancos',       icon:'🏦' },
  { href:'/tributario',   label:'Documentos',   icon:'🧾' },
  { href:'/proyecciones', label:'Proyecciones', icon:'📈' },
  { href:'/usuarios',     label:'Usuarios',     icon:'👥' },
  { href:'/asistencia',     label:'Asistencia',   icon:'🕐' },
  { href:'/kpis',         label:'KPIs',         icon:'📊' },
  { href:'/ia',           label:'Análisis IA',  icon:'🧠' },
]

// ── Helpers ────────────────────────────────────────────────────
function fmtCLP(n: number) { return '$' + Math.round(n).toLocaleString('es-CL') }
function fmtM(n: number) {
  if (n >= 1e6) return '$' + (Math.round(n / 1e5) / 10) + 'M'
  if (n >= 1000) return '$' + Math.round(n / 1000) + 'K'
  return '$' + Math.round(n)
}
function distribuirUniforme(): number[] {
  const base = Array(12).fill(Math.round(10000 / 12) / 100)
  const suma = base.reduce((a, b) => a + b, 0)
  base[11] = Math.round((100 - suma + base[11]) * 100) / 100
  return base
}
function distribuirEstacional(): number[] {
  const d = [6,6,7,8,9,10,10,10,9,8,9,8]
  const suma = d.reduce((a,b)=>a+b,0)
  return d.map(v => Math.round(v/suma*10000)/100)
}

// ── Componente ─────────────────────────────────────────────────
export default function PresupuestoPage() {
  const router = useRouter()
  const [userEmail,          setUserEmail]          = useState('')
  const [empresasPermitidas, setEmpresasPermitidas] = useState<string[]>([])
  const [esAdmin,            setEsAdmin]            = useState(true)
  const [authListo,          setAuthListo]          = useState(false)

  const [empresas,     setEmpresas]     = useState<Empresa[]>([])
  const [empresa,      setEmpresa]      = useState('')
  const [anio,         setAnio]         = useState(new Date().getFullYear())
  const [categorias,   setCategorias]   = useState<Categoria[]>([])
  const [movimientos,  setMovimientos]  = useState<Movimiento[]>([])
  const [cargando,     setCargando]     = useState(false)
  const [error,        setError]        = useState('')

  const [tab,          setTab]          = useState<'categorias'|'resumen'|'comparativo'>('categorias')
  const [tipoFiltro,   setTipoFiltro]   = useState<'all'|'ingreso'|'gasto'>('all')
  const [expandidos,   setExpandidos]   = useState<Record<string,boolean>>({})
  const [showForm,     setShowForm]     = useState(false)
  const [fNombre, setFNombre] = useState('')
  const [fTipo,   setFTipo]   = useState<'ingreso'|'gasto'>('ingreso')
  const [fMeta,   setFMeta]   = useState('')
  const [fColor,  setFColor]  = useState('#B8912E')

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session) { router.push('/login'); return }
      const email = session.user.email || ''
      setUserEmail(email)
      const { data: perfil } = await supabase
        .from('usuarios_plataforma')
        .select('rol, empresas_permitidas, modulos_permitidos')
        .eq('email', email)
        .single()
      if (perfil?.modulos_permitidos && perfil.modulos_permitidos.length > 0 && !perfil.modulos_permitidos.includes('/presupuesto')) {
        router.push(perfil.modulos_permitidos[0]); return
      }
      let perms: string[] = []
      if (perfil && perfil.rol !== 'admin' && perfil.empresas_permitidas?.length > 0) {
        perms = perfil.empresas_permitidas
        setEsAdmin(false); setEmpresasPermitidas(perms)
      } else { setEsAdmin(true); setEmpresasPermitidas([]) }

      let qEmps = supabase.from('empresas').select('id,nombre_corto,color').eq('activa', true)
      if (perms.length > 0) qEmps = qEmps.in('id', perms)
      const { data: emps } = await qEmps.order('nombre_corto')
      setEmpresas(emps || [])
      if (emps && emps.length > 0) setEmpresa(emps[0].id)

      setAuthListo(true)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => {
      if (!session) router.push('/login')
    })
    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!authListo || !empresa) return
    cargarDatosEmpresa(empresa, anio)
  }, [authListo, empresa, anio])

  async function cargarDatosEmpresa(empId: string, anioSel: number) {
    setCargando(true); setError('')
    try {
      const { data: cats, error: errC } = await supabase
        .from('presupuesto_categorias').select('*')
        .eq('empresa_id', empId).eq('anio', anioSel)
      if (errC) throw errC
      setCategorias((cats || []).map((c:any) => ({ ...c, dist: Array.isArray(c.dist) ? c.dist : JSON.parse(c.dist) })))

      const { data: movs, error: errM } = await supabase
        .from('movimientos').select('empresa_id,tipo,categoria,monto,fecha')
        .eq('empresa_id', empId)
        .gte('fecha', `${anioSel}-01-01`).lte('fecha', `${anioSel}-12-31`)
        .limit(5000)
      if (errM) throw errM
      setMovimientos(movs || [])
    } catch(e: any) {
      setError('Error conectando con la base de datos: ' + (e?.message||'desconocido'))
    } finally { setCargando(false) }
  }

  async function cerrarSesion() { await supabase.auth.signOut(); router.push('/login') }

  const cats = categorias
  const filtradas = tipoFiltro === 'all' ? cats : cats.filter(c => c.tipo === tipoFiltro)

  // Ejecutado real por categoría/mes, calculado desde Movimientos
  const ejecPorCat: Record<string, number[]> = {}
  cats.forEach(c => { ejecPorCat[c.nombre] = Array(12).fill(0) })
  movimientos.forEach(m => {
    if (!(m.categoria in ejecPorCat)) return
    const mes = parseInt(m.fecha.slice(5,7), 10) - 1
    if (mes>=0 && mes<12) ejecPorCat[m.categoria][mes] += m.monto
  })

  // Métricas globales
  const totalIngMeta = cats.filter(c=>c.tipo==='ingreso').reduce((a,c)=>a+c.meta_anual,0)
  const totalGasMeta = cats.filter(c=>c.tipo==='gasto').reduce((a,c)=>a+c.meta_anual,0)
  const utilidadMeta = totalIngMeta - totalGasMeta
  const margen       = totalIngMeta ? Math.round(utilidadMeta/totalIngMeta*100) : 0

  function getMesVal(cat: Categoria, mes: number) {
    return Math.round(cat.meta_anual * (cat.dist[mes]||0) / 100)
  }
  function getEjecMes(catNombre: string, mes: number) {
    return (ejecPorCat[catNombre] || [])[mes] || 0
  }
  function getTotalEjec(catNombre: string) {
    return (ejecPorCat[catNombre] || []).reduce((a,v)=>a+v,0)
  }
  function getPctEjec(cat: Categoria) {
    const ej = getTotalEjec(cat.nombre)
    return cat.meta_anual ? Math.round(ej/cat.meta_anual*100) : 0
  }

  async function updateMeta(cat: Categoria, val: number) {
    setCategorias(prev => prev.map(c => c.id === cat.id ? {...c, meta_anual: val} : c))
    try { await supabase.from('presupuesto_categorias').update({ meta_anual: val }).eq('id', cat.id) }
    catch(e:any) { setError('Error guardando meta: '+e.message) }
  }
  async function guardarDist(cat: Categoria, nuevoDist: number[]) {
    setCategorias(prev => prev.map(c => c.id === cat.id ? {...c, dist: nuevoDist} : c))
    try { await supabase.from('presupuesto_categorias').update({ dist: nuevoDist }).eq('id', cat.id) }
    catch(e:any) { setError('Error guardando distribución: '+e.message) }
  }
  function updateDistLocal(cat: Categoria, mes: number, val: number) {
    const nd = [...cat.dist]; nd[mes] = val
    setCategorias(prev => prev.map(c => c.id === cat.id ? {...c, dist: nd} : c))
  }
  function aplicarDist(cat: Categoria, modo: 'uniforme'|'estacional') {
    const nd = modo === 'uniforme' ? distribuirUniforme() : distribuirEstacional()
    guardarDist(cat, nd)
  }
  function toggleExpand(id: string) {
    setExpandidos(prev => ({...prev, [id]: !prev[id]}))
  }
  async function agregarCategoria() {
    if (!fNombre || !fMeta || !empresa) return
    try {
      const { data, error: err } = await supabase.from('presupuesto_categorias').insert({
        empresa_id: empresa, anio, nombre: fNombre, tipo: fTipo,
        color: fColor, meta_anual: parseFloat(fMeta) || 0,
        dist: distribuirUniforme(),
      }).select().single()
      if (err) throw err
      setCategorias(prev => [...prev, { ...data, dist: Array.isArray(data.dist) ? data.dist : JSON.parse(data.dist) }])
      setFNombre(''); setFMeta(''); setShowForm(false)
    } catch(e: any) {
      setError(e.message?.includes('duplicate') ? `Ya existe una categoría "${fNombre}" para esta empresa en ${anio}` : 'Error creando categoría: '+e.message)
    }
  }
  async function eliminarCategoria(id: string) {
    try {
      await supabase.from('presupuesto_categorias').delete().eq('id', id)
      setCategorias(prev => prev.filter(c => c.id !== id))
    } catch(e:any) { setError('Error eliminando: '+e.message) }
  }

  const barColor = (pct: number, invert = false) => {
    if (invert) return pct > 100 ? '#E24B4A' : pct > 85 ? '#EF9F27' : '#1D9E75'
    return pct >= 100 ? '#1D9E75' : pct >= 75 ? '#EF9F27' : '#E24B4A'
  }
  const badgeStyle = (pct: number, invert = false): React.CSSProperties => {
    const c = barColor(pct, invert)
    const bg = c === '#1D9E75' ? 'rgba(29,158,117,0.16)' : c === '#EF9F27' ? 'rgba(186,117,23,0.18)' : 'rgba(226,75,74,0.16)'
    const tx = c === '#1D9E75' ? '#1D9E75' : c === '#EF9F27' ? '#BA7517' : '#E24B4A'
    return { fontSize:11, padding:'2px 8px', borderRadius:999, fontWeight:500, background:bg, color:tx }
  }
  const labelEstado = (pct: number, invert = false) => {
    if (invert) return pct > 100 ? 'Excedido' : pct > 85 ? 'En límite' : 'Óptimo'
    return pct >= 100 ? 'Logrado' : pct >= 75 ? 'En curso' : 'Bajo meta'
  }

  const hoy = new Date()
  const mesesTranscurridos = anio === hoy.getFullYear() ? hoy.getMonth()+1 : 12
  const labelPeriodoComp = `Ene–${MESES[mesesTranscurridos-1]} ${anio}`

  const categoriasDisponibles = fTipo === 'ingreso' ? CATEGORIAS_INGRESO : CATEGORIAS_GASTO
  const yaUsadas = cats.map(c=>c.nombre)

  if (!authListo) return (
    <div style={{ minHeight:'100vh', display:'flex', alignItems:'center', justifyContent:'center', fontFamily:'DM Sans, sans-serif', color:'#767676' }}>
      ⏳ Verificando acceso...
    </div>
  )

  return (
    <div style={{ minHeight:'100vh', background:'#0B0B0C', fontFamily:'DM Sans, sans-serif' }}>

      {/* Sidebar */}
      <input type="checkbox" id="sidebarToggle" className="sidebar-toggle-input no-print" />
      <label htmlFor="sidebarToggle" className="sidebar-toggle-btn no-print" aria-label="Abrir menu">☰</label>
      <label htmlFor="sidebarToggle" className="sidebar-overlay no-print"></label>
      <div className="app-sidebar" style={{ position:'fixed', top:0, left:0, width:220, height:'100vh', background:'#161616', borderRight:'1px solid rgba(255,255,255,0.08)', display:'flex', flexDirection:'column', padding:'0 12px 16px', zIndex:100, overflowY:'auto' }}>
        <div style={{ height:56, display:'flex', alignItems:'center', gap:10, borderBottom:'1px solid rgba(255,255,255,0.08)', marginBottom:12, marginLeft:-12, marginRight:-12, paddingLeft:20, fontSize:15, fontWeight:600, color:'#B8912E' }}>
          📊 Finanzas Grupo
        </div>
        {NAV.map(item => (
          <Link key={item.href} href={item.href} style={{ display:'flex', alignItems:'center', gap:9, padding:'8px 10px', borderRadius:8, fontSize:13.5, color:(item as any).active?'#B8912E':'#9A9A9A', background:(item as any).active?'rgba(184,145,46,0.16)':'transparent', fontWeight:(item as any).active?500:400, textDecoration:'none', marginBottom:2 }}>
            <span style={{ fontSize:15 }}>{item.icon}</span>{item.label}
          </Link>
        ))}

        <div style={{ marginTop:'auto', paddingTop:12, borderTop:'1px solid rgba(255,255,255,0.08)' }}>
          {!esAdmin && empresasPermitidas.length > 0 && (
            <div style={{ fontSize:10, color:'#BA7517', padding:'4px 10px', background:'rgba(186,117,23,0.18)', borderRadius:6, marginBottom:6, textAlign:'center' }}>
              🔒 Vista restringida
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
          <div style={{ fontSize:15, fontWeight:600 }}>Presupuesto anual</div>
          <div style={{ display:'flex', gap:10, alignItems:'center' }}>
            <select value={empresa} onChange={e=>setEmpresa(e.target.value)} style={sel}>
              {empresas.map(e=><option key={e.id} value={e.id}>{e.nombre_corto}</option>)}
            </select>
            <select value={anio} onChange={e=>setAnio(parseInt(e.target.value))} style={sel}>
              {[2024,2025,2026,2027].map(a=><option key={a}>{a}</option>)}
            </select>
            <button onClick={()=>setShowForm(true)} style={btnP}>+ Nueva categoría</button>
          </div>
        </div>

        <div className="app-main" style={{ padding:'24px 28px' }}>
          {error && (
            <div style={{ background:'rgba(226,75,74,0.16)', border:'1px solid rgba(226,75,74,0.22)', borderRadius:10, padding:'10px 14px', fontSize:13, color:'#E24B4A', marginBottom:16, display:'flex', justifyContent:'space-between' }}>
              <span>⚠️ {error}</span>
              <button onClick={()=>setError('')} style={{ background:'transparent', border:'none', cursor:'pointer', color:'#E24B4A' }}>✕</button>
            </div>
          )}

          <div style={{ fontSize:11, color:'#767676', marginBottom:14 }}>
            💡 El "ejecutado" se calcula automáticamente desde Movimientos: usa el mismo nombre de categoría en ambos módulos para que coincida.
          </div>

          {/* Métricas */}
          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))', gap:12, marginBottom:24 }}>
            {[
              { label:'Ingreso presupuestado', value:fmtM(totalIngMeta), color:'#1D9E75', bg:'rgba(29,158,117,0.16)' },
              { label:'Gasto presupuestado',   value:fmtM(totalGasMeta), color:'#E24B4A', bg:'rgba(226,75,74,0.16)' },
              { label:'Utilidad esperada',     value:fmtM(utilidadMeta), color:'#B8912E', bg:'rgba(184,145,46,0.16)' },
              { label:'Margen objetivo',       value:margen+'%',          color:'#B8912E', bg:'rgba(184,145,46,0.16)' },
            ].map(m=>(
              <div key={m.label} style={{ background:m.bg, borderRadius:12, padding:'14px 16px' }}>
                <div style={{ fontSize:11, color:m.color, fontWeight:500, marginBottom:4, opacity:0.8 }}>{m.label}</div>
                <div style={{ fontSize:22, fontWeight:600, color:m.color }}>{m.value}</div>
              </div>
            ))}
          </div>

          {/* Formulario nueva categoría */}
          {showForm && (
            <div style={{ background:'#161616', border:'1px solid rgba(255,255,255,0.08)', borderRadius:14, padding:20, marginBottom:20 }}>
              <div style={{ fontSize:14, fontWeight:600, marginBottom:14 }}>Nueva categoría de presupuesto</div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12, marginBottom:12 }}>
                <div><label style={lbl}>Tipo</label>
                  <select value={fTipo} onChange={e=>{ setFTipo(e.target.value as 'ingreso'|'gasto'); setFNombre('') }} style={inp}>
                    <option value="ingreso">Ingreso</option>
                    <option value="gasto">Gasto</option>
                  </select>
                </div>
                <div><label style={lbl}>Categoría (igual que en Movimientos)</label>
                  <select value={fNombre} onChange={e=>setFNombre(e.target.value)} style={inp}>
                    <option value="">Seleccionar...</option>
                    {categoriasDisponibles.filter(c=>!yaUsadas.includes(c)).map(c=><option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div><label style={lbl}>Meta anual ($)</label><input type="number" value={fMeta} onChange={e=>setFMeta(e.target.value)} placeholder="0" style={inp}/></div>
                <div><label style={lbl}>Color</label>
                  <div style={{ display:'flex', gap:6, marginTop:4 }}>
                    {['#3266ad','#1D9E75','#BA7517','#D85A30','#7F77DD','#D4537E','#639922'].map(c=>(
                      <div key={c} onClick={()=>setFColor(c)} style={{ width:24, height:24, borderRadius:'50%', background:c, cursor:'pointer', border:fColor===c?'3px solid #F0EFEA':'2px solid transparent' }}/>
                    ))}
                  </div>
                </div>
              </div>
              <div style={{ display:'flex', gap:8 }}>
                <button onClick={agregarCategoria} style={{ ...btnP, flex:1 }}>Guardar categoría</button>
                <button onClick={()=>setShowForm(false)} style={{ ...btnSec, width:'auto', padding:'8px 16px' }}>Cancelar</button>
              </div>
            </div>
          )}

          {/* Tabs */}
          <div style={{ display:'flex', gap:6, marginBottom:16, flexWrap:'wrap' }}>
            {(['categorias','resumen','comparativo'] as const).map(t=>(
              <button key={t} onClick={()=>setTab(t)} style={{ padding:'6px 14px', borderRadius:8, fontSize:13, cursor:'pointer', border:'1px solid rgba(255,255,255,0.1)', background:tab===t?'rgba(184,145,46,0.16)':'#161616', color:tab===t?'#B8912E':'#9A9A9A', fontWeight:tab===t?500:400 }}>
                {t==='categorias'?'📋 Categorías':t==='resumen'?'📊 Resumen anual':'🔄 Presup. vs Real'}
              </button>
            ))}
            {tab==='categorias' && (
              <div style={{ marginLeft:'auto', display:'flex', gap:6 }}>
                {(['all','ingreso','gasto'] as const).map(f=>(
                  <button key={f} onClick={()=>setTipoFiltro(f)} style={{ padding:'6px 12px', borderRadius:8, fontSize:12, cursor:'pointer', border:'1px solid rgba(255,255,255,0.1)', background:tipoFiltro===f?'#B8912E':'#161616', color:tipoFiltro===f?'#fff':'#9A9A9A' }}>
                    {f==='all'?'Todos':f==='ingreso'?'Ingresos':'Gastos'}
                  </button>
                ))}
              </div>
            )}
          </div>

          {cargando && <div style={{ textAlign:'center', padding:'3rem', color:'#767676' }}>⏳ Cargando...</div>}

          {/* ── Tab: Categorías ── */}
          {!cargando && tab==='categorias' && (filtradas.length===0 ? (
            <div style={{ textAlign:'center', padding:'3rem', color:'#767676' }}>
              📭 Sin categorías todavía — agrega la primera con "+ Nueva categoría"
            </div>
          ) : filtradas.map(cat => {
            const pctEj = getPctEjec(cat)
            const totalMesPresup = MESES.map((_,i)=>getMesVal(cat,i))
            const sumaDistActual = cat.dist.reduce((a,b)=>a+b,0)
            const isOpen = expandidos[cat.id]

            return (
              <div key={cat.id} style={{ background:'#161616', border:'1px solid rgba(255,255,255,0.08)', borderRadius:14, padding:20, marginBottom:12 }}>
                {/* Header categoría */}
                <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:8, marginBottom:12 }}>
                  <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                    <div style={{ width:10, height:10, borderRadius:'50%', background:cat.color, flexShrink:0 }}/>
                    <div>
                      <div style={{ fontSize:14, fontWeight:600, color:'#F0EFEA' }}>{cat.nombre}</div>
                      <div style={{ fontSize:11, color:'#9A9A9A', marginTop:1 }}>
                        {cat.tipo === 'ingreso' ? '↑ Ingreso' : '↓ Gasto'} · Promedio mensual: {fmtM(cat.meta_anual/12)}
                      </div>
                    </div>
                  </div>
                  <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
                    <span style={badgeStyle(pctEj, cat.tipo==='gasto')}>{labelEstado(pctEj, cat.tipo==='gasto')}</span>
                    <button onClick={()=>toggleExpand(cat.id)} style={{ ...btnSec, width:'auto', padding:'5px 10px', fontSize:12 }}>
                      {isOpen ? '▲ Cerrar' : '▼ Distribución mensual'}
                    </button>
                    <button onClick={()=>eliminarCategoria(cat.id)} style={{ background:'transparent', border:'none', cursor:'pointer', fontSize:16, color:'#767676', padding:'4px' }}>🗑️</button>
                  </div>
                </div>

                {/* Meta editable + barra */}
                <div style={{ display:'flex', alignItems:'center', gap:12, marginBottom:10, flexWrap:'wrap' }}>
                  <div style={{ flex:1 }}>
                    <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, color:'#9A9A9A', marginBottom:4 }}>
                      <span>Meta anual</span>
                      <div style={{ display:'flex', alignItems:'center', gap:4 }}>
                        <input
                          type="number"
                          defaultValue={cat.meta_anual}
                          onBlur={e=>updateMeta(cat, parseFloat(e.target.value)||0)}
                          style={{ width:120, fontSize:13, fontWeight:600, textAlign:'right', border:'none', borderBottom:'1.5px solid rgba(255,255,255,0.12)', background:'transparent', color:'#F0EFEA', padding:'2px 4px' }}
                        />
                        <span style={{ fontSize:12, color:'#9A9A9A' }}>CLP</span>
                      </div>
                    </div>
                    <div style={{ height:8, background:'#1F1F1F', borderRadius:4, overflow:'hidden' }}>
                      <div style={{ height:'100%', borderRadius:4, transition:'width 0.4s', width:`${Math.min(100,pctEj)}%`, background:barColor(pctEj, cat.tipo==='gasto') }}/>
                    </div>
                    <div style={{ display:'flex', justifyContent:'space-between', fontSize:11, color:'#767676', marginTop:3 }}>
                      <span>Ejecutado: {fmtM(getTotalEjec(cat.nombre))} ({pctEj}%)</span>
                      <span>Meta: {fmtM(cat.meta_anual)}</span>
                    </div>
                  </div>
                </div>

                {/* Distribución mensual expandible */}
                {isOpen && (
                  <div style={{ borderTop:'1px solid rgba(255,255,255,0.08)', paddingTop:14, marginTop:4 }}>
                    <div style={{ display:'flex', gap:6, marginBottom:10, flexWrap:'wrap', alignItems:'center' }}>
                      <span style={{ fontSize:12, color:'#9A9A9A' }}>Distribuir:</span>
                      <button onClick={()=>aplicarDist(cat,'uniforme')} style={{ ...btnSec, width:'auto', padding:'4px 10px', fontSize:11 }}>Uniforme</button>
                      <button onClick={()=>aplicarDist(cat,'estacional')} style={{ ...btnSec, width:'auto', padding:'4px 10px', fontSize:11 }}>Estacional</button>
                      <button onClick={()=>guardarDist(cat, cat.dist)} style={{ ...btnSec, width:'auto', padding:'4px 10px', fontSize:11, background:'#B8912E', color:'#fff', border:'none' }}>💾 Guardar</button>
                      <span style={{ marginLeft:'auto', fontSize:11, color: Math.abs(sumaDistActual-100) < 0.5 ? '#1D9E75' : '#E24B4A', fontWeight:500 }}>
                        Suma: {Math.round(sumaDistActual)}%
                      </span>
                    </div>
                    <div style={{ display:'grid', gridTemplateColumns:'repeat(6,1fr)', gap:6 }}>
                      {MESES.map((mes,i)=>(
                        <div key={mes} style={{ textAlign:'center' }}>
                          <div style={{ fontSize:10, color:'#767676', marginBottom:3 }}>{mes}</div>
                          <input
                            type="number" step="0.1" min="0" max="100"
                            value={Math.round(cat.dist[i]*10)/10}
                            onChange={e=>updateDistLocal(cat, i, parseFloat(e.target.value)||0)}
                            style={{ width:'100%', fontSize:11, textAlign:'center', padding:'4px 2px', border:'1px solid rgba(255,255,255,0.14)', borderRadius:6, background:'#1A1A1A', color:'#F0EFEA' }}
                          />
                          <div style={{ fontSize:10, color:'#767676', marginTop:2 }}>{fmtM(totalMesPresup[i])}</div>
                          {getEjecMes(cat.nombre,i) > 0 && (
                            <div style={{ fontSize:10, color:'#1D9E75', marginTop:1 }}>✓ {fmtM(getEjecMes(cat.nombre,i))}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )
          }))}

          {/* ── Tab: Resumen anual ── */}
          {!cargando && tab==='resumen' && (
            <div style={{ background:'#161616', border:'1px solid rgba(255,255,255,0.08)', borderRadius:14, overflow:'hidden' }}>
              <div style={{ overflowX:'auto' }}>
                <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12, minWidth:700 }}>
                  <thead>
                    <tr style={{ background:'#1A1A1A' }}>
                      <th style={th}>Categoría</th>
                      {MESES.map(m=><th key={m} style={{ ...th, textAlign:'right' }}>{m}</th>)}
                      <th style={{ ...th, textAlign:'right' }}>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr><td colSpan={14} style={{ padding:'6px 14px', fontSize:10, fontWeight:600, color:'#1D9E75', textTransform:'uppercase', letterSpacing:'0.06em', background:'rgba(29,158,117,0.12)' }}>INGRESOS</td></tr>
                    {cats.filter(c=>c.tipo==='ingreso').map(cat=>(
                      <tr key={cat.id}>
                        <td style={{ padding:'8px 14px', fontWeight:500, color:'#F0EFEA' }}>
                          <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                            <div style={{ width:8, height:8, borderRadius:'50%', background:cat.color }}/>
                            {cat.nombre}
                          </div>
                        </td>
                        {MESES.map((_,i)=>(
                          <td key={i} style={{ padding:'8px 8px', textAlign:'right', color:'#C9C9C9' }}>{fmtM(getMesVal(cat,i))}</td>
                        ))}
                        <td style={{ padding:'8px 14px', textAlign:'right', fontWeight:600, color:'#1D9E75' }}>{fmtM(cat.meta_anual)}</td>
                      </tr>
                    ))}
                    <tr><td colSpan={14} style={{ padding:'6px 14px', fontSize:10, fontWeight:600, color:'#E24B4A', textTransform:'uppercase', letterSpacing:'0.06em', background:'rgba(226,75,74,0.12)' }}>GASTOS</td></tr>
                    {cats.filter(c=>c.tipo==='gasto').map(cat=>(
                      <tr key={cat.id}>
                        <td style={{ padding:'8px 14px', fontWeight:500, color:'#F0EFEA' }}>
                          <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                            <div style={{ width:8, height:8, borderRadius:'50%', background:cat.color }}/>
                            {cat.nombre}
                          </div>
                        </td>
                        {MESES.map((_,i)=>(
                          <td key={i} style={{ padding:'8px 8px', textAlign:'right', color:'#C9C9C9' }}>{fmtM(getMesVal(cat,i))}</td>
                        ))}
                        <td style={{ padding:'8px 14px', textAlign:'right', fontWeight:600, color:'#E24B4A' }}>{fmtM(cat.meta_anual)}</td>
                      </tr>
                    ))}
                    <tr style={{ background:'#141414', borderTop:'2px solid rgba(255,255,255,0.1)' }}>
                      <td style={{ padding:'10px 14px', fontWeight:700, fontSize:13 }}>Resultado neto</td>
                      {MESES.map((_,i)=>{
                        const ing = cats.filter(c=>c.tipo==='ingreso').reduce((a,c)=>a+getMesVal(c,i),0)
                        const gas = cats.filter(c=>c.tipo==='gasto').reduce((a,c)=>a+getMesVal(c,i),0)
                        const neto = ing - gas
                        return <td key={i} style={{ padding:'10px 8px', textAlign:'right', fontWeight:600, color:neto>=0?'#1D9E75':'#E24B4A' }}>{fmtM(neto)}</td>
                      })}
                      <td style={{ padding:'10px 14px', textAlign:'right', fontWeight:700, fontSize:13, color:utilidadMeta>=0?'#1D9E75':'#E24B4A' }}>{fmtM(utilidadMeta)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ── Tab: Comparativo ── */}
          {!cargando && tab==='comparativo' && (
            <div style={{ background:'#161616', border:'1px solid rgba(255,255,255,0.08)', borderRadius:14, padding:20 }}>
              <div style={{ fontSize:13, color:'#9A9A9A', marginBottom:16 }}>
                Comparando presupuesto vs ejecución real ({labelPeriodoComp})
              </div>
              {cats.length===0 ? (
                <div style={{ textAlign:'center', padding:'2rem', color:'#767676' }}>Sin categorías todavía</div>
              ) : cats.map(cat => {
                const ejTotal = ejecPorCat[cat.nombre]?.slice(0,mesesTranscurridos).reduce((a,v)=>a+v,0) || 0
                const metaAcum  = cat.dist.slice(0,mesesTranscurridos).reduce((a,d)=>a+cat.meta_anual*d/100,0)
                const pct = metaAcum ? Math.round(ejTotal/metaAcum*100) : 0
                const variacion = metaAcum ? Math.round((ejTotal - metaAcum)/metaAcum*100) : 0
                return (
                  <div key={cat.id} style={{ marginBottom:18 }}>
                    <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:6, flexWrap:'wrap', gap:6 }}>
                      <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                        <div style={{ width:9, height:9, borderRadius:'50%', background:cat.color }}/>
                        <span style={{ fontSize:13, fontWeight:500, color:'#F0EFEA' }}>{cat.nombre}</span>
                        <span style={{ fontSize:11, padding:'1px 7px', borderRadius:999, fontWeight:500,
                          background:cat.tipo==='ingreso'?'rgba(29,158,117,0.16)':'rgba(226,75,74,0.16)',
                          color:cat.tipo==='ingreso'?'#1D9E75':'#E24B4A' }}>
                          {cat.tipo}
                        </span>
                      </div>
                      <div style={{ display:'flex', gap:12, fontSize:12, flexWrap:'wrap' }}>
                        <span style={{ color:'#9A9A9A' }}>Meta a la fecha: <strong style={{ color:'#F0EFEA' }}>{fmtM(metaAcum)}</strong></span>
                        <span style={{ color:'#9A9A9A' }}>Real: <strong style={{ color: cat.tipo==='ingreso'?'#1D9E75':'#E24B4A' }}>{fmtM(ejTotal)}</strong></span>
                        <span style={{ fontWeight:600, color: variacion >= 0 ? (cat.tipo==='ingreso'?'#1D9E75':'#E24B4A') : (cat.tipo==='ingreso'?'#E24B4A':'#1D9E75') }}>
                          {variacion >= 0 ? '+' : ''}{variacion}%
                        </span>
                      </div>
                    </div>
                    <div style={{ display:'flex', gap:4, alignItems:'center' }}>
                      <span style={{ fontSize:10, color:'#767676', width:50, flexShrink:0 }}>Meta</span>
                      <div style={{ flex:1, height:7, background:'#1F1F1F', borderRadius:4, overflow:'hidden' }}>
                        <div style={{ height:'100%', borderRadius:4, width:'100%', background:cat.color, opacity:0.3 }}/>
                      </div>
                    </div>
                    <div style={{ display:'flex', gap:4, alignItems:'center', marginTop:3 }}>
                      <span style={{ fontSize:10, color:'#767676', width:50, flexShrink:0 }}>Real</span>
                      <div style={{ flex:1, height:7, background:'#1F1F1F', borderRadius:4, overflow:'hidden' }}>
                        <div style={{ height:'100%', borderRadius:4, transition:'width 0.5s', width:`${Math.min(100,pct)}%`, background:barColor(pct, cat.tipo==='gasto') }}/>
                      </div>
                      <span style={{ fontSize:11, fontWeight:500, width:36, textAlign:'right', color:barColor(pct, cat.tipo==='gasto') }}>{pct}%</span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

        </div>
      </div>
    </div>
  )
}

// ── Estilos ────────────────────────────────────────────────────
const sel: React.CSSProperties = { fontSize:13, padding:'6px 10px', border:'1px solid rgba(255,255,255,0.16)', borderRadius:8, background:'#161616', color:'#F0EFEA' }
const btnP: React.CSSProperties = { display:'flex', alignItems:'center', gap:6, padding:'7px 14px', borderRadius:8, border:'none', background:'#B8912E', color:'#fff', fontSize:13, fontWeight:500, cursor:'pointer' }
const btnSec: React.CSSProperties = { display:'flex', alignItems:'center', justifyContent:'center', gap:6, padding:'8px 16px', borderRadius:8, fontSize:13, fontWeight:500, cursor:'pointer', border:'1px solid rgba(255,255,255,0.14)', background:'#161616', color:'#F0EFEA', width:'100%' }
const lbl: React.CSSProperties = { display:'block', fontSize:12, fontWeight:500, color:'#9A9A9A', marginBottom:4 }
const inp: React.CSSProperties = { width:'100%', padding:'8px 10px', fontSize:13, border:'1px solid rgba(255,255,255,0.16)', borderRadius:8, background:'#161616', color:'#F0EFEA', fontFamily:'DM Sans, sans-serif' }
const th: React.CSSProperties  = { textAlign:'left', padding:'9px 8px', fontWeight:500, color:'#9A9A9A', borderBottom:'1px solid rgba(255,255,255,0.08)', whiteSpace:'nowrap', fontSize:12 }
