const canvas=document.querySelector('#skyline'),tip=document.querySelector('#tooltip'),title=document.querySelector('#detail-title'),copy=document.querySelector('#detail-copy'),kicker=document.querySelector('#detail-kicker'),link=document.querySelector('#day-link'),clear=document.querySelector('#clear');
const palette=['#151b23','#033a16','#196c2e','#2ea043','#56d364'];
const format=new Intl.DateTimeFormat('en',{dateStyle:'full',timeZone:'UTC'});
let days=[],user='Senyoj',selected=-1,hovered=-1,focusDay=0,sceneAPI;
function label(day){return `${day.count.toLocaleString()} contribution${day.count===1?'':'s'} · ${day.date}`;}
function inspect(index,pin=false){
 if(index<0||!days[index]){if(selected>=0)return;kicker.textContent='Hover a building';title.textContent='One day. One building.';copy.textContent='Height shows contributions. Color matches GitHub’s activity level.';link.hidden=true;clear.hidden=true;sceneAPI?.highlight(-1);return;}
 if(pin){selected=index;focusDay=index;document.querySelectorAll('#calendar button').forEach((button,i)=>button.setAttribute('aria-pressed',String(i===index)));}
 const day=days[index];kicker.textContent=pin||selected===index?'Selected day':'Daily activity';title.textContent=format.format(new Date(`${day.date}T12:00:00Z`));copy.textContent=`${day.count.toLocaleString()} contribution${day.count===1?'':'s'} · GitHub intensity ${day.level} of 4. ${day.count?'Taller buildings represent more activity.':'A flat tile marks a day with no contributions.'}`;
 const next=new Date(`${day.date}T00:00:00Z`);next.setUTCDate(next.getUTCDate()+1);
 link.href=`https://github.com/${encodeURIComponent(user)}?tab=overview&from=${day.date}&to=${next.toISOString().slice(0,10)}`;link.hidden=false;clear.hidden=selected<0;sceneAPI?.highlight(index);
}
function unpin(){selected=-1;document.querySelectorAll('#calendar button').forEach(button=>button.setAttribute('aria-pressed','false'));inspect(hovered);}
clear.onclick=unpin;
try{
 const response=await fetch('./activity.json');if(!response.ok)throw Error('Calendar unavailable');const data=await response.json();days=data.days;user=data.user;
 if(!Array.isArray(days)||!days.length||days.some(day=>!/^\d{4}-\d{2}-\d{2}$/.test(day.date)||!Number.isInteger(day.count)||day.count<0||!Number.isInteger(day.level)||day.level<0||day.level>4))throw Error('Invalid activity data');
 document.querySelector('#summary').textContent=`${days.reduce((sum,day)=>sum+day.count,0).toLocaleString()} contributions across ${days.length} days. Built from ${user}’s public GitHub calendar.`;
 const calendar=document.querySelector('#calendar');days.forEach((day,index)=>{const button=document.createElement('button');button.type='button';button.setAttribute('aria-pressed','false');button.setAttribute('aria-label',label(day));button.style.borderLeft=`3px solid ${palette[day.level]}`;const date=document.createElement('span');date.textContent=day.date;const count=document.createElement('small');count.textContent=`${day.count} contributions`;button.append(date,count);button.onclick=()=>inspect(index,true);calendar.append(button);});
 try{await buildScene();}catch(error){console.error(error);document.querySelector('#error').hidden=false;canvas.hidden=true;}
}catch(error){document.querySelector('#summary').textContent='The calendar could not load. Please refresh to try again.';document.querySelector('#error').hidden=false;console.error(error);}

async function buildScene(){
 const THREE=await import('three'),{OrbitControls}=await import('three/addons/controls/OrbitControls.js');
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:false});renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));renderer.setClearColor(0x0d1117);renderer.outputColorSpace=THREE.SRGBColorSpace;
 const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(38,1,.1,500),controls=new OrbitControls(camera,canvas);
 controls.enableDamping=!reduced.matches;controls.dampingFactor=.09;controls.minDistance=12;controls.maxDistance=110;controls.minPolarAngle=.16;controls.maxPolarAngle=Math.PI*.47;controls.screenSpacePanning=true;
 const first=new Date(`${days[0].date}T12:00:00Z`),offset=first.getUTCDay();const weeks=Math.ceil((days.length+offset)/7),max=Math.max(1,...days.map(day=>day.count));
 const geometry=new THREE.BoxGeometry(.86,1,.86),material=new THREE.MeshBasicMaterial({color:0xffffff});
 // Face shading is baked per vertex so the top is exactly the GitHub activity color.
 const positions=geometry.attributes.position,colors=[];
 for(let i=0;i<positions.count;i++){const normalY=geometry.attributes.normal.getY(i),normalX=geometry.attributes.normal.getX(i);const shade=normalY>.5?1:normalX>.5?.65:.82;colors.push(shade,shade,shade);}geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));material.vertexColors=true;
 const towers=new THREE.InstancedMesh(geometry,material,days.length),dummy=new THREE.Object3D(),bases=[];
 days.forEach((day,index)=>{const slot=index+offset,week=Math.floor(slot/7),weekday=slot%7,height=day.count?.3+5.5*Math.log1p(day.count)/Math.log1p(max):.06;dummy.position.set(week-(weeks-1)/2,height/2,weekday-3);dummy.scale.set(1,height,1);dummy.updateMatrix();towers.setMatrixAt(index,dummy.matrix);towers.setColorAt(index,new THREE.Color(palette[day.level]));bases.push({position:dummy.position.clone(),height});});scene.add(towers);
 const outline=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(.9,1,.9)),new THREE.LineBasicMaterial({color:0xe6edf3}));outline.visible=false;scene.add(outline);
 const grid=new THREE.GridHelper(80,80,0x212b36,0x151e28);grid.position.y=-.06;scene.add(grid);
 // Stars are stable, subdued points outside the calendar, not animated particles.
 const starPositions=[];for(let i=0;i<160;i++){const angle=i*2.399963,radius=28+(i%11)*1.7;starPositions.push(Math.cos(angle)*radius,-.1,Math.sin(angle)*radius);}const stars=new THREE.BufferGeometry();stars.setAttribute('position',new THREE.Float32BufferAttribute(starPositions,3));scene.add(new THREE.Points(stars,new THREE.PointsMaterial({color:0x45536a,size:.07,sizeAttenuation:true})));
 let frame=0,visible=true,mouse=null,down=null,dragging=false;const raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2();
 function hit(event){const r=canvas.getBoundingClientRect();pointer.set((event.clientX-r.left)/r.width*2-1,-(event.clientY-r.top)/r.height*2+1);raycaster.setFromCamera(pointer,camera);return raycaster.intersectObject(towers)[0]?.instanceId??-1;}
 function highlight(index){outline.visible=index>=0;if(index>=0){outline.position.copy(bases[index].position);outline.scale.set(1,bases[index].height+.045,1);}wake();}
 function showTip(event,index){tip.textContent=label(days[index]);tip.hidden=false;const x=Math.min(innerWidth-230,Math.max(12,event.clientX+16)),y=Math.min(innerHeight-65,Math.max(12,event.clientY+16));tip.style.left=`${x}px`;tip.style.top=`${y}px`;}
 canvas.addEventListener('pointerdown',event=>{down={x:event.clientX,y:event.clientY,id:event.pointerId};dragging=false;});
 canvas.addEventListener('pointermove',event=>{mouse={clientX:event.clientX,clientY:event.clientY};if(down&&Math.hypot(event.clientX-down.x,event.clientY-down.y)>5)dragging=true;if(down){tip.hidden=true;return;}const index=hit(event);hovered=index;if(index>=0){showTip(event,index);if(selected<0)inspect(index);}else{tip.hidden=true;if(selected<0)inspect(-1);}});
 canvas.addEventListener('pointerup',event=>{if(down?.id===event.pointerId&&!dragging){const index=hit(event);if(index>=0)inspect(index,true);}down=null;dragging=false;});
 function cancel(){down=null;dragging=false;tip.hidden=true;hovered=-1;if(selected<0)inspect(-1);}
 canvas.addEventListener('pointerleave',cancel);canvas.addEventListener('pointercancel',cancel);window.addEventListener('blur',cancel);
 canvas.addEventListener('keydown',event=>{if(event.key==='Escape'){unpin();return;}if(event.key==='Home'){reset();return;}const increments={ArrowLeft:-7,ArrowRight:7,ArrowUp:-1,ArrowDown:1};if(event.key in increments){event.preventDefault();focusDay=Math.max(0,Math.min(days.length-1,focusDay+increments[event.key]));inspect(focusDay,true);}else if(event.key==='Enter'){event.preventDefault();inspect(focusDay,true);}});
 function draw(){frame=0;if(!visible||document.hidden)return;const moving=controls.update();renderer.render(scene,camera);if(moving)wake();}
 function wake(){if(!frame&&visible&&!document.hidden)frame=requestAnimationFrame(draw);}
 function reset(){const width=canvas.clientWidth,height=canvas.clientHeight,aspect=width/height;const distance=Math.max(52,31/(Math.tan(THREE.MathUtils.degToRad(19))*Math.max(.3,aspect)));controls.maxDistance=Math.max(150,distance*1.7);camera.position.set(-distance*.18,distance*.55,distance*.72);controls.target.set(0,1,0);controls.update();wake();}
 controls.addEventListener('change',()=>{tip.hidden=true;wake();});controls.addEventListener('start',()=>{tip.hidden=true;});
 const resize=new ResizeObserver(()=>{const r=canvas.getBoundingClientRect();if(!r.width||!r.height)return;camera.aspect=r.width/r.height;camera.updateProjectionMatrix();renderer.setSize(r.width,r.height,false);reset();});resize.observe(canvas);
 new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;if(visible)wake();else{cancelAnimationFrame(frame);frame=0;}}).observe(canvas);
 document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelAnimationFrame(frame);frame=0;}else wake();});reduced.addEventListener('change',()=>{controls.enableDamping=!reduced.matches;wake();});
 sceneAPI={highlight};document.querySelector('#reset').onclick=reset;reset();
}
