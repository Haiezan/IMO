// Original IMO companions. Profiles describe the animal in bind space (Y up,
// muzzle along +Z). The resulting indexed skin needs a single draw per pass.
import * as THREE from "../speed-chase/three.module.min.js";

// Coat, shadow, marking, alternate coat and alternate shadow.
const coats = {
  fire:    [0xff7047, 0x96344e, 0xffc044, 0xf05c97, 0x743c75],
  water:   [0x269af3, 0x22459a, 0x55f2eb, 0x23bcb2, 0x153f74],
  grass:   [0x3ecb84, 0x127666, 0xc6ef52, 0x8bcd45, 0x216e77],
  thunder: [0xffbd25, 0x603465, 0x5afbfa, 0xff8148, 0x423b85],
  ice:     [0x87ddff, 0x565ac5, 0xf897d7, 0xc799fc, 0x4159b8],
  rock:    [0xc28153, 0x694057, 0xffbe46, 0xdd8674, 0x475580],
  light:   [0xffdd72, 0xe46440, 0xff935a, 0xffae94, 0xd13868],
  dark:    [0x8e6aea, 0x3c2a70, 0x6affda, 0x5371ca, 0x392f7d],
  wind:    [0x3ad7c2, 0x155571, 0xffdc7b, 0xf8876e, 0x663859],
  crystal: [0xe47ebe, 0x63398f, 0x8dfffa, 0x65b7f9, 0x494496]
};
const cream=0xfff6d9, ink=0x201d40, pearl=0xffffff, gold=0xffcf53;
const sides=[-1,1], tau=2*Math.PI;
const templates=new Map();

// One contour per row: centre, two radii, optional tint, optional blend to
// second joint. Shared vertices along the seam keep the cheek normals smooth.
function sculpt(quality) {
  const position=[], color=[], index=[], skinIndex=[], skinWeight=[];
  const joints=[], ids=Object.create(null);
  const ratio=quality==="low"?.67:quality==="medium"?.84:1;
  const segments=n=>ratio===1?n:Math.min(n,Math.max(6,2*Math.round(n*ratio/2)));
  function joint(name,parent,x,y,z) {
    ids[name]=joints.length;
    joints.push({name,parent,x,y,z});
  }
  const c=new THREE.Color();
  function loft(bone,paint,rows,n=12,{second=bone,back=false,yaw=0,across=false}={}) {
    const ca=Math.cos(yaw), sa=Math.sin(yaw);
    n=segments(n);
    let start=0, prev=0;
    for(let i=0;i<rows.length;i++){
      const [x,y,z,rx,depth,tint=paint,w=0]=rows[i];
      c.set(tint);
      const r=Math.round(c.r*255),g=Math.round(c.g*255),b=Math.round(c.b*255);
      const weight=Math.round(w*255), base=position.length/3;
      // Share one tip across a fan instead of skinning a degenerate cap ring.
      const count=rx<1e-6&&depth<1e-6?1:n;
      for(let j=0;j<count;j++){
        const a=j*tau/n, u=Math.sin(a)*rx, v=Math.cos(a)*depth;
        if(across) position.push(x,y-u,z+v);
        else if(back) position.push(x+u,y+v,z);
        else position.push(x+ca*u+sa*v,y,z+ca*v-sa*u);
        color.push(r,g,b);
        skinIndex.push(ids[bone],ids[second],0,0);
        skinWeight.push(255-weight,weight,0,0);
      }
      if(i)for(let j=0;j<n;j++){
        const next=(j+1)%n;
        if(prev>1)index.push(start+j,start+next,count===1?base:base+j);
        if(count>1)index.push(prev===1?start:start+next,base+next,base+j);
      }
      start=base;prev=count;
    }
  }
  function oval(bone,paint,x,y,z,rx,ry=rx,rz=rx,yaw=0,n=10) {
    const rows=[], count=Math.ceil(segments(n)*.55);
    for(let i=0;i<=count;i++){
      const t=Math.PI*(i/count-.5);
      rows.push([x,y+ry*Math.sin(t),z,rx*Math.cos(t),rz*Math.cos(t)]);
    }
    loft(bone,paint,rows,n,{yaw});
  }
  function finish(){
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute("position",new THREE.Float32BufferAttribute(position,3));
    geometry.setAttribute("color",new THREE.Uint8BufferAttribute(color,3,true));
    geometry.setAttribute("skinIndex",new THREE.Uint8BufferAttribute(skinIndex,4));
    geometry.setAttribute("skinWeight",new THREE.Uint8BufferAttribute(skinWeight,4,true));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const normal=Int8Array.from(geometry.attributes.normal.array,x=>Math.round(x*127));
    geometry.setAttribute("normal",new THREE.BufferAttribute(normal,3,true));
    return {geometry,joints,refs:0};
  }
  return {joint,loft,oval,finish};
}

function model(id,stage,skin,variant,quality) {
  const {joint,loft,oval,finish}=sculpt(quality);
  const palette=coats[id], hue=variant*.009;
  const fur=new THREE.Color(palette[skin?3:0]).offsetHSL(hue,0,0);
  const shade=new THREE.Color(palette[skin?4:1]).offsetHSL(hue,0,0);
  const trim=skin?0x8afff7:palette[2], scarf=skin?0x833990:0x143963;
  const face=id==="dark" || id==="ice" || id==="crystal"?0xf4eaff:cream;
  const bird=id==="thunder" || id==="light", stout=id==="rock" || id==="crystal";
  const w=stout?1.12:bird?1.04:id==="grass"?.91:1;

  joint("hips",null,0,.31,0);
  joint("chest","hips",0,.48,0);
  joint("knot","chest",.186,.71,-.284);
  joint("head","chest",0,.865,.015);
  joint("mouth","head",0,.955,.523);
  joint("tail","hips",0,.4,-.22);
  joint("tip","tail",0,.51,-.65);
  for(const s of sides) {
    joint("leg"+s,"hips",s*.16,.32,0);
    joint("arm"+s,"chest",s*.316,.664,0);
    joint("paw"+s,"arm"+s,s*.415,.456,.08);
    if(id==="dark" || id==="wind") joint("wing"+s,"chest",s*.18,.647,-.224);
    joint("ear"+s,"head",s*.30,1.39,0);
    joint("eye"+s,"head",s*.207,1.16,.47);
  }

  // Pear-shaped torso, knitted collar, compass brooch and segmented limbs.
  loft("hips",fur,[
    [0,.147,0,0,0,shade],[0,.176,0,.25*w,.215,shade],
    [0,.256,-.018,.343*w,.279,fur,.12],[0,.39,-.02,.385*w,.315,fur,.45],
    [0,.54,-.018,.36*w,.304,fur,.8],[0,.732,0,.293*w,.249,fur,1],
    [0,.86,0,.194,.19,fur,1],[0,.898,0,0,0,fur,1]
  ],18,{second:"chest"});
  oval("chest",face,0,.451,.199,.25*w,.248,.151,0,18);
  loft("chest",scarf,[
    [0,.595,.01,0,0],[0,.626,.01,.34*w,.309],
    [0,.662,.01,.388*w,.357,stage?gold:scarf],[0,.695,.01,.394*w,.36],
    [0,.777,0,.388*w,.356],[0,.822,0,.34,.308],[0,.828,0,0,0]
  ],18);
  oval("chest",gold,0,.672,.362,.104,.105,.042);
  loft("chest",skin?trim:fur,[[0,.59,.394,0,0],[0,.673,.395,.076,.044],[0,.751,.394,0,0]],6);
  // The trailing ends of the expedition scarf remain visible from behind.
  const thread=skin?0x61ffde:id==="fire"||bird?0x158ab6:0xfa543b;
  for(let i=0;i<2;i++){
    const x=.261+i*.19;
    loft("knot",thread,[[x,.218+i*.196,-.571,0,0],
      [x,.282+i*.196,-.549,.083,.028,gold],[x,.346+i*.18,-.526,.093,.033],
      [.239+i*.112,.556+i*.041,-.421,.098,.049],[.186,.716,-.313,.049,.044],
      [.186,.742,-.263,0,0]],8);
  }
  oval("chest",thread,.186,.695,-.296,.112,.091,.116);
  for(const s of sides){
    const x=s*.176*w, leg="leg"+s, arm="arm"+s, paw="paw"+s;
    loft(leg,bird?trim:shade,[
      [x,.005,.065,0,0],[x,.025,.073,.144,.185],
      [x,.08,.087,.151,.211],[x,.141,.061,.148,.187,bird?gold:fur],
      [x,.225,0,.138,.138,fur],[x,.322,-.019,.138,.14,fur],[x,.373,0,0,0,fur]
    ]);
    if(bird){
      for(let i=0;i<3;i++){
        const f=.395+i*.057;
        loft(arm,i===1?trim:fur,[
          [s*f,.211+i*.048,-.205+i*.154,0,0,shade,1],
          [s*f,.324+i*.05,-.175+i*.145,.079,.108,shade,.88],
          [s*f,.52,-.11+i*.099,.089,.123,fur,.16],
          [s*.308,.697,.01,.069,.115],[s*.293,.751,.01,0,0]
        ],10,{second:paw});
      }
    }else{
      loft(arm,fur,[
        [s*.442,.25,.179,0,0,shade,1],[s*.445,.277,.172,.086,.102,shade,1],
        [s*.445,.358,.149,.134,.137,stout?shade:face,1],
        [s*.438,.422,.114,.137,.147,fur,.65],[s*.411,.526,.047,.125,.13,fur,.12],
        [s*.348,.647,.003,.122,.134],[s*.305,.697,0,.09,.121],[s*.298,.732,0,0,0]
      ],12,{second:paw});
    }
  }

  // Broad cheeks transition into a narrower forehead. The separate eyelids,
  // iris glints and jaw follow the head even while the body twists.
  loft("head",fur,[
    [0,.751,.058,0,0,shade],[0,.776,.06,.249*w,.239],
    [0,.817,.063,.377*w,.322],[0,.907,.062,.506*w,.401],
    [0,1.015,.052,.558*w,.459],[0,1.134,.039,.548*w,.471],
    [0,1.241,.024,.523*w,.455],[0,1.359,.007,.472*w,.413],
    [0,1.458,-.015,.385*w,.335],[0,1.525,-.022,.246*w,.238],
    [0,1.557,-.019,.128,.141],[0,1.568,-.022,0,0]
  ],24);
  for(const s of sides){
    const eye="eye"+s;
    const ex=s*.212*w, yaw=s*.36, eZ=bird?.497:id==="wind"?.479:.465;
    if(bird || id==="water"){
      oval("head",bird?face:shade,ex,1.134,.368,.256,.244,bird?.15:.122,yaw,14);
    }
    if(id!=="water" && !bird){
      oval("head",face,s*.119,1.001,.435,.191,.126,.113,s*.17,14);
    }
    if(!bird){
      oval("head",id==="dark"?0xff9ab2:0xfd8e89,s*.361*w,1.012,.394,.08,.04,.022,s*.59);
    }
    if(id==="water") oval("head",face,s*.11,1,.463,.161,.104,.109,s*.18,14);
    oval(eye,ink,ex,1.156,eZ,.096,.126,.052,yaw,14);
    oval(eye,id==="dark"?trim:0x4d8097,ex+s*.016,1.096,eZ+.033,.057,.032,.014,yaw);
    oval(eye,pearl,ex-.022+s*.016,1.205,eZ+.047,.034,.039,.015,yaw,8);
    oval(eye,pearl,ex+.033+s*.012,1.149,eZ+.049,.015,.015,.011,yaw,7);
    if(!bird) oval("head",trim,s*.186*w,1.33,.402,.068,.029,.024,s*.36);
  }
  if(bird) {
    loft("mouth",0xf3802c,[[0,.943,.523,0,0],[0,1.036,.534,.095,.09,gold],
      [0,1.095,.483,.079,.072],[0,1.126,.461,0,0]],8);
  }else{
    loft("mouth",ink,[[-.086,.977,.553,0,0],[-.062,.965,.554,.011,.012],
      [0,.95,.555,.014,.016],[.062,.965,.554,.011,.012],[.086,.977,.553,0,0]],8,{across:true});
    oval("mouth",ink,0,.945,.536,.058,.039,.027);
    oval("mouth",0xf36b82,0,.927,.55,.038,.02,.014);
    loft("head",ink,[[0,.986,.554,0,0],[0,1.025,.553,.066,.04],[0,1.056,.545,.064,.033],
      [0,1.071,.536,0,0]],10);
  }
  const parts={loft,oval,fur,shade,trim,face};
  features[id](parts);
  if(stage) {
    // An evolving circlet. The second tier adds upward fins and a centre jewel.
    for(const s of sides){
      loft("head",gold,[[s*.094,1.409,.35,0,0],[s*.124,1.475,.303,.087,.062],
        [s*.249,1.56,.208,0,0]],8);
      if(stage===2) loft("head",trim,[[s*.079,1.48,.302,0,0],[s*.13,1.519,.268,.062,.032],
        [s*.203,1.697,.194,0,0]],6);
    }
    loft("head",stage===2?gold:trim,[[0,1.335,.43,0,0],[0,1.465,.345,.113,.089],
      [0,stage===2?1.745:1.588,.244,0,0]],6);
    if(stage===2) oval("head",trim,0,1.481,.408,.055,.063,.042);
  }
  return finish();
}

const features={
  wind({loft,oval,fur,shade,trim,face}){
    for(const s of sides){
      const wing="wing"+s, ear="ear"+s;
      // A crescent of pale facial fur runs from the jaw up to each rounded ear.
      loft("head",face,[[s*.122,.823,.31,0,0],[s*.197,.956,.401,.203,.074],
        [s*.24,1.099,.398,.201,.105],[s*.269,1.229,.378,.172,.092],
        [s*.354,1.329,.295,.128,.055],[s*.474,1.367,.202,0,0]],14,{yaw:s*.48});
      oval(ear,shade,s*.413,1.435,-.015,.153,.202,.111,s*.45);
      oval(ear,trim,s*.431,1.457,.054,.102,.138,.063,s*.45);
      loft(ear,face,[[s*.416,1.482,.013,0,0],[s*.519,1.542,.031,.065,.043],
        [s*.609,1.659,-.025,0,0]],8);
      // The curved leading edge and two-colour sail share the same shoulder.
      loft(wing,face,[[s*.235,.218,-.129,0,0],[s*.4,.299,-.149,.167,.074],
        [s*.456,.426,-.154,.226,.086],[s*.493,.553,-.149,.289,.083,trim],
        [s*.505,.679,-.14,.351,.077,fur],[s*.582,.745,-.126,.344,.066,shade],
        [s*.83,.802,-.141,.158,.064,shade],[s*1.042,.869,-.155,0,0,trim]],12);
      loft(wing,trim,[[s*.464,.31,-.139,0,0],[s*.603,.419,-.133,.06,.057],
        [s*.738,.591,-.111,.064,.059],[s*.941,.755,-.13,.042,.036],
        [s*1.042,.869,-.155,0,0,face]],7);
    }
    loft("head",shade,[[0,1.143,.496,0,0],[0,1.284,.429,.045,.018],
      [0,1.426,.321,.079,.041],[0,1.514,.204,.067,.052],[0,1.566,.011,0,0]],8);
    // The broad striped rudder is weighted to the base and tip for curved turns.
    loft("tail",shade,[[0,.267,-.225,0,0],[0,.339,-.408,.123,.197],
      [.103,.436,-.629,.196,.248,fur,.12],[.199,.574,-.797,.24,.271,fur,.29],
      [.337,.779,-.921,.279,.255,shade,.53],[.419,.946,-.912,.275,.244,face,.71],
      [.413,1.148,-.851,.262,.232,fur,.94],[.346,1.308,-.761,.194,.159,trim,1],
      [.208,1.423,-.687,.117,.127,face,1],[.023,1.475,-.647,0,0,face,1]
    ],14,{second:"tip"});
  },
  crystal({loft,oval,fur,shade,trim,face}){
    // The prismatic muzzle horn is angled forward so it stays clear of the eyes.
    loft("head",shade,[[0,1.032,.476,0,0],[0,1.067,.518,.088,.099],
      [0,1.118,.543,.101,.111,shade],[0,1.153,.562,.089,.102,trim],
      [0,1.298,.639,.063,.068,trim],[0,1.438,.748,0,0,pearl]],6);
    for(const s of sides){
      const ear="ear"+s, arm="arm"+s;
      loft(ear,shade,[[s*.328,1.273,-.05,0,0],[s*.46,1.381,-.07,.139,.129],
        [s*.557,1.51,-.086,.14,.11,fur],[s*.597,1.619,-.081,.093,.077,fur],
        [s*.646,1.676,-.09,0,0,fur]],10);
      loft(ear,face,[[s*.488,1.387,.024,0,0],[s*.56,1.496,.008,.088,.049],
        [s*.62,1.603,-.013,0,0]],8);
      oval("head",shade,s*.146,.994,.551,.021,.015,.013,s*.42,7);
      loft(arm,shade,[[s*.345,.44,.066,0,0],[s*.417,.51,.072,.153,.162],
        [s*.392,.582,.053,.164,.159,trim],[s*.383,.68,.027,.142,.131,shade],
        [s*.308,.756,-.013,0,0,shade]],8);
      for(let i=0;i<2;i++){
        const x=.131+i*.228, z=-.249+i*.036;
        loft("head",shade,[[s*x,1.31,z,0,0],[s*x,1.411,z,.131,.14],
          [s*(x+.028),1.515,z-.035,.101,.117,trim],
          [s*(x+.086),1.724-i*.11,z-.119,0,0,face]],6);
        loft("chest",shade,[[s*x,.216,z,0,0],[s*x,.366,z-.063,.195,.184],
          [s*x,.561,z-.139,.18,.205,shade],[s*(x+.047),.671,z-.176,.143,.142,fur],
          [s*(x+.076),.816-i*.147,z-.347,0,0,trim]],7);
      }
    }
    loft("tail",fur,[[0,.38,-.198,0,0],[0,.29,-.434,.067,.079],
      [0,.193,-.631,.051,.055,shade,.58],[0,.219,-.755,.047,.058,shade,1],
      [0,.253,-.844,.119,.117,trim,1],[0,.286,-.946,0,0,face,1]],7,{back:true,second:"tip"});
  },
  fire({loft,fur,shade,trim,face}){
    for(const s of sides){
      const ear="ear"+s;
      loft(ear,fur,[[s*.303,1.236,0,0,0],[s*.341,1.379,-.019,.192,.146],
        [s*.38,1.511,-.049,.17,.127],[s*.448,1.658,-.056,.11,.083,shade],
        [s*.507,1.789,-.064,.05,.056,shade],[s*.519,1.816,-.066,0,0,shade]]);
      loft(ear,0xffb797,[[s*.353,1.384,.098,0,0],[s*.381,1.471,.077,.097,.044],
        [s*.438,1.609,.033,.052,.025],[s*.493,1.719,.015,0,0]],10);
      loft("head",face,[[s*.335,.835,.182,0,0],[s*.438,.933,.151,.109,.151],
        [s*.52,1.012,.138,.071,.104],[s*.652,1.081,.109,0,0]],10);
    }
    loft("tail",fur,[[0,.402,-.167,0,0],[0,.411,-.397,.141,.121],
      [.053,.446,-.57,.216,.205,fur,.25],[.123,.577,-.739,.261,.269,fur,.62],
      [.202,.73,-.872,.246,.257,trim,1],[.256,.943,-.987,.171,.192,face,1],
      [.264,1.13,-1.017,.09,.138,face,1],[.186,1.281,-1.048,0,0,face,1]
    ],14,{back:true,second:"tip"});
  },
  water({loft,oval,fur,shade,trim,face}){
    for(const s of sides){
      oval("ear"+s,shade,s*.421,1.384,-.02,.172,.174,.107);
      oval("ear"+s,trim,s*.447,1.394,.046,.109,.117,.054);
      for(let i=0;i<3;i++) oval("head",shade,s*(.104+.036*i),.985+.027*(i%2),.569-.006*i,.011,.013,.014,0,6);
    }
    loft("head",trim,[[-.102,1.474,.008,0,0],[-.107,1.536,.021,.119,.12],
      [-.065,1.616,.024,.087,.081],[.046,1.694,.019,0,0]]);
    oval("head",trim,.135,1.554,-.055,.082);
    loft("tail",shade,[[0,.36,-.121,0,0],[0,.321,-.39,.103,.116],
      [0,.268,-.608,.166,.083,shade,.39],[0,.221,-.821,.254,.075,fur,1],
      [0,.19,-1.068,.226,.06,trim,1],[0,.212,-1.207,0,0,face,1]
    ],14,{back:true,second:"tip"});
  },
  grass({loft,oval,fur,shade,trim,face}){
    for(const s of sides){
      const ear="ear"+s;
      loft(ear,shade,[[s*.354,1.19,.012,0,0],[s*.488,1.295,.004,.166,.098],
        [s*.551,1.391,-.056,.161,.092,fur],[s*.738,1.54,-.134,0,0,trim]]);
      loft(ear,trim,[[s*.449,1.268,.092,0,0],[s*.561,1.36,.063,.085,.038],
        [s*.708,1.505,-.077,0,0]]);
      loft("head",0x894445,[[s*.24,1.391,.006,0,0],[s*.279,1.478,-.065,.071,.075],
        [s*.347,1.616,-.139,.058,.062],[s*.284,1.721,-.157,.043,.051,gold],
        [s*.271,1.762,-.169,0,0,gold]],9);
      loft("head",0x91463c,[[s*.312,1.558,-.089,0,0],[s*.423,1.622,-.116,.055,.051],
        [s*.482,1.733,-.112,.045,.049,gold],[s*.476,1.772,-.137,0,0,gold]],9);
      oval("head",face,s*.37,1.235,.311,.044,.042,.016,s*.71);
      oval("head",face,s*.419,1.176,.295,.026,.025,.016,s*.8);
    }
    loft("tail",face,[[0,.332,-.233,0,0],[0,.416,-.372,.131,.121],
      [0,.556,-.468,.156,.149],[0,.732,-.524,0,0]]);
  },
  thunder({loft,fur,shade,trim}){
    for(const s of sides){
      const ear="ear"+s;
      loft(ear,shade,[[s*.254,1.254,.126,0,0],[s*.375,1.395,.051,.164,.134],
        [s*.532,1.506,-.033,.115,.096],[s*.643,1.663,-.154,0,0,fur]]);
      loft("head",shade,[[s*.095,1.238,.459,0,0],[s*.184,1.314,.404,.139,.063],
        [s*.339,1.397,.309,.117,.076],[s*.507,1.544,.131,0,0]]);
      loft("head",trim,[[s*.152,1.3,.461,0,0],[s*.233,1.344,.431,.068,.031],
        [s*.394,1.454,.297,0,0]],8);
      loft("tail",shade,[[0,.438,-.245,0,0],[s*.119,.441,-.47,.134,.064],
        [s*.191,.553,-.722,.102,.06,trim],[s*.271,.609,-.822,0,0]
      ],10,{back:true});
    }
  },
  ice({loft,oval,fur,shade,trim,face}){
    for(const s of sides){
      const ear="ear"+s;
      loft(ear,fur,[[s*.246,1.349,-.063,0,0],[s*.284,1.488,-.082,.102,.109],
        [s*.335,1.681,-.1,.129,.092,face],[s*.383,1.869,-.14,.124,.097,face],
        [s*.4,1.983,-.13,.086,.081,shade],[s*.41,2.028,-.119,0,0,shade]]);
      loft(ear,trim,[[s*.301,1.482,.014,0,0],[s*.342,1.681,-.02,.069,.029],
        [s*.382,1.843,-.061,.073,.036],[s*.396,1.929,-.059,0,0]]);
      for(let i=0;i<3;i++) oval("chest",face,s*(.121+.094*i),.733,.277-i*.063,.133,.097,.121);
    }
    oval("tail",face,0,.458,-.425,.207,.211,.219);
  },
  rock({loft,oval,fur,shade,trim}){
    for(const s of sides){
      const ear="ear"+s;
      loft(ear,shade,[[s*.362,1.222,-.015,0,0],[s*.452,1.341,-.113,.176,.169],
        [s*.503,1.491,-.128,.103,.107,fur],[s*.512,1.56,-.114,0,0,trim]],7);
      oval("arm"+s,shade,s*.441,.601,.024,.171,.157,.203,0,8);
      oval("arm"+s,trim,s*.509,.624,.141,.079,.077,.092,0,7);
    }
    for(let i=0;i<3;i++){
      const y=1.279+i*.066;
      loft("head",i===1?fur:shade,[[0,y,-.015,0,0],[0,y+.066,-.005,.61-i*.052,.451-i*.032],
        [0,y+.172,-.005,.53-i*.061,.369-i*.044],[0,y+.212,-.005,0,0]],10);
      oval("chest",i===1?fur:shade,0,.314+i*.172,-.244,.425,.196,.302,0,10);
    }
    loft("tail",shade,[[0,.367,-.242,0,0],[0,.268,-.488,.179,.15],
      [0,.214,-.641,.127,.113,fur,.56],[0,.24,-.802,.089,.088,trim,1],
      [0,.318,-1.013,0,0,trim,1]],10,{back:true,second:"tip"});
  },
  light({loft,fur,shade,trim,face}){
    for(const s of sides){
      for(let i=0;i<3;i++){
        const x=.298+i*.081;
        loft("ear"+s,i===2?trim:face,[[s*x,1.059,.062,0,0],[s*x,1.27,.015,.127,.132],
          [s*(x+.056),1.409-i*.047,-.035,.114,.081],[s*(x+.224),1.621-i*.119,-.095,0,0]],10);
      }
      loft("tail",shade,[[0,.451,-.182,0,0],[s*.096,.478,-.502,.129,.104],
        [s*.173,.626,-.682,.134,.077,trim,.68],[s*.225,.877,-.836,0,0,face,1]
      ],10,{back:true,second:"tip"});
    }
    loft("head",fur,[[0,1.421,.116,0,0],[0,1.564,.071,.118,.117],
      [0,1.692,-.011,.091,.116,trim],[0,1.744,-.263,0,0,shade]]);
  },
  dark({loft,oval,fur,shade,trim}){
    for(const s of sides){
      loft("ear"+s,shade,[[s*.262,1.31,0,0,0],[s*.349,1.431,.018,.163,.125],
        [s*.39,1.588,.049,.088,.086],[s*.382,1.772,.161,0,0]]);
      loft("ear"+s,trim,[[s*.305,1.424,.143,0,0],[s*.351,1.492,.137,.071,.036],
        [s*.386,1.65,.149,0,0]]);
      // Separate shoulder bones keep the membranes attached during punches.
      for(let i=0;i<3;i++){
        const x=.323+.154*i;
        loft("wing"+s,shade,[[s*(x+.079),.304+.072*i,-.424,0,0,trim],
          [s*x,.578+.041*i,-.34,.124,.078,fur],
          [s*x,.736+.047*i,-.34,.125,.071,shade],
          [s*(x+.066),.831+.058*i,-.301,.074,.047,shade],
          [s*(x+.174),.942+.005*i,-.356,0,0,shade]],9);
      }
      oval("wing"+s,shade,s*.238,.656,-.263,.11,.132,.116);
      loft("mouth",pearl,[[s*.067,.901,.54,0,0],[s*.075,.974,.545,.03,.021],
        [s*.076,.985,.535,0,0]],7);
    }
    loft("tail",shade,[[0,.419,-.193,0,0],[0,.405,-.491,.046,.042],
      [0,.486,-.678,.04,.044,shade,.71],[0,.527,-.75,.119,.103,trim,1],
      [0,.593,-.898,0,0,trim,1]],7,{back:true,second:"tip"});
  }
};

function rig(template,root,material) {
  const joints=Object.create(null), bones=[], origins=Object.create(null);
  const mesh=new THREE.SkinnedMesh(template.geometry,material);
  mesh.castShadow=true;
  for(const {name,parent,x,y,z} of template.joints){
    const bone=new THREE.Bone();
    bone.name=name;
    const p=origins[parent];
    bone.position.set(x-(p?.x||0),y-(p?.y||0),z-(p?.z||0));
    origins[name]={x,y,z};
    (joints[parent] || mesh).add(bone);
    bones.push(bone);
    joints[name]=bone;
  }
  root.add(mesh);
  mesh.bind(new THREE.Skeleton(bones));
  // Conservative action bounds including the fox tail, raised wings and hop.
  mesh.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,1,0),1.82);
  return {mesh,joints};
}

const pulse=(time,duration)=>Math.sin(Math.min(1,time/duration)*Math.PI);

export function createActor(id,{level=1,skin=false,variant=0,quality="high"}={}) {
  if(!Object.hasOwn(coats,id)) throw new RangeError("Unknown companion: "+id);
  const stage=level>=5?2:level>=3?1:0;
  variant=(variant|0)%7;
  const key=[id,stage,!!skin,variant].join("/");
  function acquire(tier){
    const name=key+"/"+tier;
    if(!templates.has(name))templates.set(name,model(id,stage,skin,variant,tier));
    const entry=templates.get(name);
    entry.refs++;
    return entry;
  }
  let template=acquire(quality);
  function release(){
    if(--template.refs===0){
      templates.delete(key+"/"+quality);
      template.geometry.dispose();
    }
  }
  const root=new THREE.Group();
  root.name="companion-"+id;
  const material=new THREE.MeshLambertMaterial({vertexColors:true,emissive:coats[id][0],emissiveIntensity:0});
  const {mesh,joints}=rig(template,root,material);
  mesh.scale.setScalar((id==="ice"?.84:.9)+stage*.027);
  const {hips,chest,knot,head,tail,tip,mouth}=joints;
  const limbs=sides.map(s=>({s,eye:joints["eye"+s],ear:joints["ear"+s],
    leg:joints["leg"+s],arm:joints["arm"+s],paw:joints["paw"+s],wing:joints["wing"+s]}));
  const bird=id==="light" || id==="thunder";
  const winged=bird || id==="dark" || id==="wind";
  function animate(action="idle",time=0){
    const t=time, breathe=Math.sin(3.25*t), sway=Math.sin(2.4*t);
    const run=action==="run", moving=run || action==="walk";
    const phase=(run?15:8.5)*t, stride=moving?Math.sin(phase):0;
    const jump=action==="jump", win=action==="win", lose=action==="lose";
    const hit=action==="hit"?pulse(t,.19):0;
    const attack=action==="attack"?pulse(t,.3):0;
    const guard=action==="guard"?Math.min(1,t*9):0;
    const dodge=action==="dodge"?pulse(t,.36):0;
    const burst=action==="ultimate"?pulse(t,.7):0;
    const cast=action==="cast"?pulse(t,.46):0;
    const cheer=win?Math.abs(Math.sin(5*t)):0;
    const fold=lose?Math.min(1,t*4):0;
    const tuck=jump?.74+.26*Math.sin(t*9):0;
    const bounce=moving?Math.abs(stride)*(run?.074:.044):.011*(breathe+1);
    const flap=winged?Math.sin(t*(moving?15:5))*(moving?.48:.11):0;
    const stomp=attack*.18-hit*.25+guard*.18+fold*.3;

    hips.position.y=.31+bounce+cheer*.238+tuck*.081+burst*.305+cast*.071-guard*.055-fold*.104;
    hips.position.z=.136*attack-.1*hit;
    hips.rotation.set(0,action==="ultimate"?tau*Math.min(1,t/.7):0,dodge*.45);
    chest.rotation.set(stomp+(run?.19:.018*breathe)-.13*burst,-attack*.58+stride*.12,win?.13*sway:.039*sway);
    knot.rotation.set(.053*breathe+(run?.661:.057)+.27*tuck+.13*stride,.227*sway,.11*stride);
    head.rotation.set(-.115+.048*breathe-.11*cheer-.098*hit+.285*fold-stomp*.35,
      .115*sway+.41*attack-.09*stride,.057*Math.cos(t*2.4)+hit*.201+fold*.264);
    tail.rotation.set(.07*breathe+.13*stride-.04*fold,.18*Math.sin(t*(moving?9:3.5))+.31*attack,.024*sway);
    tip.rotation.y=.157*Math.sin(5*t+.67);
    mouth.scale.y=bird?1:win?1.42:lose?.51:.52+cast*.86+burst*.8+attack*.61+.064*breathe;
    const blink=Math.max(0,1-Math.abs((t+variant*.28)%3.43-2.83)*13);
    const squint=Math.max(blink,hit,fold,cheer*.96);
    for(const part of limbs){
      const {s,leg,arm,paw,ear,eye,wing}=part;
      if(id==="wind"){
        const glide=Math.max(tuck,cheer,burst);
        wing.rotation.set(.157*stride,s*(.69-.56*glide+.58*flap),s*(-.44+.54*glide-.33*fold));
      }else if(wing)wing.rotation.set(.22*stride,s*(.28+flap),s*(.2*cheer+.2*burst-.4*fold));
      const step=s*stride, lift=moving?Math.max(0,s*Math.cos(phase)):0;
      leg.position.y=.01+lift*(run?.086:.062)-.012*breathe;
      leg.rotation.set(step*(run?.89:.57)+tuck*(.4+s*.44)+dodge*.47+fold*.81,
        s*.064,s*(burst*.32+guard*.18+cheer*.26));
      arm.rotation.set(-step*(run?.78:.47)-guard*1.45-cast*.9-burst*.64+fold*.37-(s===1?1.64:-.64)*attack,
        -s*guard*.63,s*(.053*breathe+.09+tuck*.66+flap+cheer*.32+(win?1.11:0)+
          hit*.62+cast*.67+burst*1.39+dodge*.6-guard*.39));
      paw.rotation.x=-.19*lift-.22*guard-.22*cast;
      ear.rotation.set(.083*breathe+.127*stride-.31*attack+.47*fold-.183*tuck,0,
        s*(.055*sway+.089*cheer-.24*fold-.17*hit));
      eye.scale.y=(1-.935*squint)*(1-.29*guard-.23*attack);
      eye.rotation.z=s*(attack*.25+guard*.19-fold*.35-cheer*.22);
    }
    material.emissiveIntensity=.34*hit+.32*burst+.135*cast;
  }
  let disposed=false;
  // Topology changes keep joint indices and the live pose intact.
  root.userData.setActorQuality=tier=>{
    if(disposed || tier===quality)return;
    const next=acquire(tier);
    release();
    quality=tier;
    template=next;
    mesh.geometry=next.geometry;
  };
  function dispose(){
    if(disposed)return;
    disposed=true;
    delete root.userData.setActorQuality;
    root.removeFromParent();
    mesh.skeleton.dispose();
    material.dispose();
    release();
  }
  animate();
  return {root,animate,dispose};
}
