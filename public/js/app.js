// HARD_WHERE? - front-end logic: login, dashboard, products, stock movements, charts
const $=s=>document.querySelector(s),peso=n=>'₱'+Number(n).toLocaleString('en-PH',{maximumFractionDigits:0});
if(window.Chart){Chart.defaults.font.family='Barlow,sans-serif';Chart.defaults.color='#65737f'}
const today=()=>{const d=new Date();return new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10)};
function applyTheme(d){document.documentElement.dataset.theme=d?'dark':'light';try{localStorage.setItem('dark',d?'1':'0')}catch(e){}if(window.Chart){Chart.defaults.color=d?'#8f9ca8':'#65737f';Chart.defaults.borderColor=d?'#263441':'#e3e7eb'}$('#theme').innerHTML=d?'☀️&nbsp; Light mode':'🌙&nbsp; Dark mode'}
let dark=false;try{dark=localStorage.getItem('dark')==='1'}catch(e){}
function countUp(){document.querySelectorAll('.kpi b').forEach(b=>{const m=b.textContent.match(/^(₱?)([\d,]+)$/);if(!m)return;const to=+m[2].replace(/,/g,''),pre=m[1],t0=performance.now();(function f(t){const p=Math.min(1,(t-t0)/700);b.textContent=pre+Math.round(to*(1-Math.pow(1-p,3))).toLocaleString();if(p<1)requestAnimationFrame(f)})(t0)})}
let token=sessionStorage.getItem('t'),products=[],editId=null,charts={};
async function api(url,opt={}){
  const r=await fetch(url,{...opt,headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:opt.body?JSON.stringify(opt.body):undefined});
  const d=await r.json().catch(()=>({}));
  if(r.status===401&&url!=='/api/login'){logout();}
  if(!r.ok)throw new Error(d.error||'Request failed.');return d}
function toast(m){const t=$('#toast');t.textContent=m;t.style.display='block';setTimeout(()=>t.style.display='none',2500)}
function logout(){sessionStorage.removeItem('t');location.reload()}
let regMode=false;
$('#lt').onclick=e=>{e.preventDefault();regMode=!regMode;$('#cl').style.display=regMode?'block':'none';$('#lh').textContent=regMode?'Create your account':'Welcome back';$('#lb').textContent=regMode?'Create account':'Log in';$('#lt').textContent=regMode?'Already have an account? Log in':'New here? Create an account';$('#le').textContent='';$('#p').autocomplete=regMode?'new-password':'current-password'};
$('#lf').onsubmit=async e=>{e.preventDefault();if(regMode&&$('#p').value!==$('#p2').value){$('#le').textContent='Passwords do not match.';return}try{const d=await api(regMode?'/api/register':'/api/login',{method:'POST',body:{username:$('#u').value,password:$('#p').value}});token=d.token;sessionStorage.setItem('t',token);sessionStorage.setItem('un',d.username);start()}catch(x){$('#le').textContent=x.message}};
$('#out').onclick=logout;
document.querySelectorAll('nav [data-t]').forEach(b=>b.onclick=()=>{document.querySelectorAll('nav [data-t],.tab').forEach(x=>x.classList.remove('on'));b.classList.add('on');$('#'+b.dataset.t).classList.add('on');refresh()});
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());

async function start(){$('#who').textContent='Signed in as '+(sessionStorage.getItem('un')||'');const hr=new Date().getHours();$('#greet').textContent=(hr<12?'Good morning':hr<18?'Good afternoon':'Good evening')+'. Here is how your store is doing, '+new Date().toLocaleDateString('en-PH',{weekday:'long',month:'long',day:'numeric'})+'.';$('#login').style.display='none';$('#app').style.display='grid';refresh()}
async function refresh(){try{await Promise.all([loadDash(),loadProducts(),loadMoves()])}catch(e){toast(e.message)}}
const li=(arr,f)=>arr.length?arr.map(f).join(''):'<li class="empty">Nothing here right now.</li>';
async function loadDash(){
  const a=await api('/api/analytics?days='+$('#rng').value),t=a.totals;
  $('#kpis').innerHTML=`<div class="kpi"><b>${t.products}</b><span>Products</span></div><div class="kpi"><b>${t.units.toLocaleString()}</b><span>Units on hand</span></div><div class="kpi ok"><b>${peso(t.value)}</b><span>Stock value</span></div><div class="kpi warn"><b>${t.lowCount}</b><span>Need reorder</span></div><div class="kpi"><b>${peso(t.deadValue)}</b><span>Cash tied in slow items</span></div>`;
  countUp();
  $('#low').innerHTML=li(a.low,p=>`<li><span>${p.name}<br><small class="empty">${p.stock} ${p.unit} left · ${p.daysLeft===null?'no recent sales':'about '+p.daysLeft+' days'}</small></span><span class="tag low">Order ${p.suggest}</span></li>`);
  $('#rev').innerHTML=li(a.topRev,p=>`<li><span>${p.name}</span><b>${peso(p.revenue)}</b></li>`);
  $('#fast').innerHTML=li(a.fast,p=>`<li><span>${p.name}</span><b>${p.sold30} sold</b></li>`);
  $('#slow').innerHTML=li(a.slow,p=>`<li><span>${p.name}</span><span>${p.sold30} sold · ${p.stock} left</span></li>`);
  draw('c1','line',a.trend.map(x=>x.date.slice(5)),[{label:'Sold',data:a.trend.map(x=>x.out_qty||0),borderColor:'#d23b30',backgroundColor:'rgba(210,59,48,.14)',fill:true,pointRadius:a.trend.length<=15?3:0,borderWidth:2.5,tension:.35},{label:'Restocked',data:a.trend.map(x=>x.in_qty||0),borderColor:'#3b82c4',backgroundColor:'rgba(59,130,196,.12)',fill:true,pointRadius:a.trend.length<=15?3:0,borderWidth:2.5,tension:.35}]);
  draw('c2','bar',a.byCat.map(x=>x.category),[{label:'Value (₱)',data:a.byCat.map(x=>x.value),backgroundColor:'#ffc20e',borderRadius:8,maxBarThickness:46}]);
  loadWx()}
function draw(id,type,labels,datasets){charts[id]&&charts[id].destroy();charts[id]=new Chart($('#'+id),{type,data:{labels,datasets},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:datasets.length>1}}}})}
async function loadWx(){try{const w=await api('/api/insights/weather');
  $('#wx').innerHTML=`<p><b>${w.rain} mm</b> of rain expected in the next 7 days. ${w.tip}</p><p>Watch: ${w.items.length?w.items.map(i=>`${i.name} (${i.stock} left)`).join(', '):'no items in '+w.categories.join(', ')+' are running low.'}</p>`}
  catch(e){$('#wx').textContent=e.message}}

async function loadProducts(){products=await api('/api/products');const cv=$('#cf').value;$('#cf').innerHTML='<option value="">All categories</option>'+[...new Set(products.map(p=>p.category))].sort().map(c=>`<option>${c}</option>`).join('');$('#cf').value=cv;renderProducts();
  $('#cats').innerHTML=[...new Set(products.map(p=>p.category))].map(c=>`<option value="${c}">`).join('');
  $('#ms').innerHTML=products.map(p=>`<option value="${p.id}">${p.name} (${p.stock} ${p.unit})</option>`).join('')}
function renderProducts(){const q=$('#q').value.toLowerCase();
  $('#pt').innerHTML=products.filter(p=>(p.name+p.sku).toLowerCase().includes(q)&&(!$('#cf').value||p.category===$('#cf').value)).map(p=>`<tr><td>${p.sku}</td><td>${p.name}</td><td>${p.category}</td><td>${p.date_added||'–'}</td><td>${peso(p.price)}</td><td>${p.stock} ${p.unit}</td><td>${p.sold30>0?Math.floor(p.stock/(p.sold30/30))+' d':'–'}</td><td><span class="tag ${p.stock<=p.reorder_level?'low':'ok'}">${p.stock<=p.reorder_level?'Low stock':'In stock'}</span></td><td><button class="btn ghost sm" onclick="edit(${p.id})">Edit</button> <button class="btn ghost sm" onclick="del(${p.id})">Delete</button></td></tr>`).join('')||'<tr><td colspan="9" class="empty">No products found. Add one to get started.</td></tr>'}
$('#q').oninput=renderProducts;$('#cf').onchange=renderProducts;$('#rng').onchange=()=>loadDash().catch(e=>toast(e.message));
$('#add').onclick=()=>{editId=null;$('#pf').reset();$('#pdate').value=today();$('#pdate').max=today();$('#pdt').textContent='Add product';$('#sl').style.display='block';$('#slt').textContent='Opening stock';$('#pe').textContent='';$('#pd').showModal()};
window.edit=id=>{const p=products.find(x=>x.id===id);editId=id;$('#pdt').textContent='Edit product';$('#sl').style.display='block';$('#slt').textContent='Stock on hand (a change is saved as a stock adjustment)';$('#pe').textContent='';
  for(const k of ['sku','unit','name','category','price','reorder_level','stock'])$('#pf').elements[k].value=p[k];$('#pdate').value=p.date_added||today();$('#pdate').max=today();$('#pd').showModal()};
window.del=async id=>{if(!confirm('Delete this product and its movement history?'))return;try{await api('/api/products/'+id,{method:'DELETE'});toast('Product deleted');refresh()}catch(e){toast(e.message)}};
$('#pf').onsubmit=async e=>{e.preventDefault();const b=Object.fromEntries(new FormData(e.target));
  try{await api(editId?'/api/products/'+editId:'/api/products',{method:editId?'PUT':'POST',body:b});$('#pd').close();toast('Product saved');refresh()}catch(x){$('#pe').textContent=x.message}};

async function loadMoves(){const m=window.moves=await api('/api/movements');
  $('#mt').innerHTML=m.map(x=>`<tr><td>${x.date}</td><td>${x.name}</td><td><span class="tag ${x.type==='OUT'?'low':'ok'}">${x.note==='Stock adjustment'?(x.type==='OUT'?'Adjust −':'Adjust +'):x.type==='OUT'?'Sale':'Delivery'}</span></td><td>${x.qty}</td><td>${x.note||''}</td><td><button class="btn ghost sm" onclick="editMove(${x.id})">Edit</button> <button class="btn ghost sm" onclick="delMove(${x.id})">Delete</button></td></tr>`).join('')}
$('#addm').onclick=()=>{editMid=null;$('#mdt').textContent='Record movement';$('#mf').reset();$('#mdate').value=today();$('#mdate').max=today();$('#me').textContent='';$('#md').showModal()};
$('#mf').onsubmit=async e=>{e.preventDefault();try{await api(editMid?'/api/movements/'+editMid:'/api/movements',{method:editMid?'PUT':'POST',body:Object.fromEntries(new FormData(e.target))});$('#md').close();toast('Movement saved');refresh()}catch(x){$('#me').textContent=x.message}};
$('#csv').onclick=async()=>{const r=await fetch('/api/report.csv',{headers:{Authorization:'Bearer '+token}});const a=document.createElement('a');a.href=URL.createObjectURL(await r.blob());a.download='inventory-report.csv';a.click()};
window.delMove=async id=>{if(!confirm('Delete this record? The product stock will be corrected.'))return;try{await api('/api/movements/'+id,{method:'DELETE'});toast('Movement deleted');refresh()}catch(e){alert(e.message)}};
let editMid=null;
window.editMove=id=>{const m=window.moves.find(x=>x.id===id),f=$('#mf').elements;editMid=id;$('#mdt').textContent='Edit movement';f.product_id.value=m.product_id;f.type.value=m.type;f.qty.value=m.qty;f.date.value=m.date;f.note.value=m.note||'';$('#mdate').max=today();$('#me').textContent='';$('#md').showModal()};
applyTheme(dark);$('#theme').onclick=()=>{dark=!dark;applyTheme(dark);if($('#app').style.display==='grid')loadDash().catch(()=>{})};
if(token)start();
