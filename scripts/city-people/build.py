# PG1 City people: two walkers (woman, man) from the MakeHuman base mesh
# (CC0 1.0), dressed, posed arms-down, simplified, packed for the shader.
import numpy as np, json, struct, sys, bpy
from mathutils.kdtree import KDTree
D='/tmp/mh/makehuman/makehuman/data/'
V0=[];F={};g=None
for l in open(D+'3dobjs/base.obj'):
    p=l.split()
    if not p: continue
    if p[0]=='v': V0.append([float(x) for x in p[1:4]])
    elif p[0]=='g': g=p[1]
    elif p[0]=='f': F.setdefault(g,[]).append([int(x.split('/')[0])-1 for x in p[1:]])
V0=np.array(V0)
def target(n):
    t=np.zeros_like(V0)
    for l in open(D+'targets/macrodetails/'+n+'.target'):
        if l[0]=='#' or not l.strip(): continue
        a=l.split(); t[int(a[0])]=[float(x) for x in a[1:4]]
    return t
W=json.load(open(D+'rigs/default_weights.mhw'))['weights']
BONES=['pelvis','spine','head','thighL','thighR','shinL','shinR','footL','footR','armL','armR','foreL','foreR']
def bone(n):
    s=0 if n.endswith('.L') else 1; b=n.split('.')[0]
    if b in('root','pelvis','special04','special05','special06'): return 0 if b in('root','pelvis') else 2
    if b in('spine05','spine04'): return 0
    if b.startswith(('spine','breast','clavicle','shoulder')): return 1
    if b.startswith('neck'): return 2 if b!='neck01' else 1
    if b.startswith('upperleg'): return 3+s
    if b.startswith('lowerleg'): return 5+s
    if b.startswith(('foot','toe')): return 7+s
    if b.startswith('upperarm'): return 9+s
    if b.startswith(('lowerarm','wrist','finger','metacarpal')): return 11+s
    return 2
N=len(V0); BW=np.zeros((N,13)); RAW={}
for n,l in W.items():
    b=bone(n); v=np.zeros(N)
    for i,w in l: BW[i,b]+=w; v[i]=w
    RAW[n]=v
BW/=np.maximum(BW.sum(1,keepdims=True),1e-9)
def grp(*names): return [q for n in names for q in F[n]]
def ids(fs): return np.unique([i for q in fs for i in q])
def jnt(V,n): return V[ids(F['joint-'+n])].mean(0)
def normals(V,fs):
    n=np.zeros_like(V)
    for q in fs:
        c=np.cross(V[q[2]]-V[q[0]],V[q[-1]]-V[q[1]] if len(q)==4 else V[q[2]]-V[q[1]])
        for i in q: n[i]+=c
    return n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-9)
def smooth(P,fs,it,lam=0.5,keep=None):
    a={}
    for q in fs:
        for k in range(len(q)): a.setdefault(q[k],set()).add(q[k-1]); a.setdefault(q[k-1],set()).add(q[k])
    key=np.array(list(a)); P=P.copy()
    I=np.concatenate([[k]*len(a[k]) for k in key]).astype(int); J=np.concatenate([list(a[k]) for k in key]).astype(int)
    for _ in range(it):
        s=np.zeros_like(P); np.add.at(s,I,P[J]); c=np.bincount(I,minlength=len(P))[:,None]
        m=np.where(c>0,s/np.maximum(c,1),P); d=(m-P)*lam
        if keep is not None: d*= (1-keep)[:,None]
        P+=d
    return P
def rot(axis,a):
    x,y,z=axis/np.linalg.norm(axis); c,s=np.cos(a),np.sin(a); C=1-c
    return np.array([[c+x*x*C,x*y*C-z*s,x*z*C+y*s],[y*x*C+z*s,c+y*y*C,y*z*C-x*s],[z*x*C-y*s,z*y*C+x*s,c+z*z*C]])
def between(a,b):
    a=a/np.linalg.norm(a);b=b/np.linalg.norm(b);x=np.cross(a,b);n=np.linalg.norm(x)
    return np.eye(3) if n<1e-6 else rot(x,np.arctan2(n,a@b))
PART=dict(top=1,skin=2,trousers=3,shoes=4,hairA=5,bag=6,coat=7,hairB=8,eye=9,beanie=10,case=11)
def reduce(P,fs,tris,shade_smooth=True,imp=None):
    used=ids(fs); m=-np.ones(len(P),int); m[used]=range(len(used))
    me=bpy.data.meshes.new('m'); me.from_pydata([tuple(p) for p in P[used]],[],[[int(m[i]) for i in q] for q in fs]); me.update()
    ob=bpy.data.objects.new('o',me); bpy.context.scene.collection.objects.link(ob); bpy.context.view_layer.objects.active=ob
    t=sum(len(q)-2 for q in fs)
    if t>tris:
        d=ob.modifiers.new('d','DECIMATE'); d.ratio=tris/t; d.use_collapse_triangulate=True
        if imp is not None:
            vg=ob.vertex_groups.new(name='i')
            for k,i in enumerate(used): vg.add([k],float(imp[i]),'REPLACE')
            d.vertex_group='i'; d.vertex_group_factor=6; d.invert_vertex_group=True
    else: ob.modifiers.new('t','TRIANGULATE')
    ev=ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    Q=np.array([v.co[:] for v in ev.vertices]); T=[list(p.vertices) for p in ev.polygons]; T=[t for t in T if len(t)==3]
    bpy.data.objects.remove(ob)
    return Q,T
def person(kind,lod):
    # kind: female, male, child. Three heritages: the mean is the mesh, two deltas morph it.
    sex='male' if kind=='male' else 'female'; age='child' if kind=='child' else 'young'; sexes=('female','male') if kind=='child' else (kind,)
    V=V0.copy(); R={h:sum(target(f'{h}-{x}-{age}') for x in sexes)/len(sexes) for h in('african','asian','caucasian')}
    for h in R: V+=R[h]/3
    for x in sexes: V+=target(f'universal-{x}-{age}-averagemuscle-averageweight')/len(sexes)
    mean=sum(R.values())/3; DA=R['african']-mean; DB=R['asian']-mean
    K=(jnt(V,'neck')[1]-jnt(V,'ground')[1])/14.0; print(kind,'K',round(K,3))
    L=lambda n: max(12,int(n*lod))
    # arms down, legs under the hips
    J={}
    for s,k in(('l',0),('r',1)):
        sh,el,ha=jnt(V,s+'-shoulder'),jnt(V,s+'-elbow'),jnt(V,s+'-hand')
        hip,kn,an=jnt(V,s+'-upper-leg'),jnt(V,s+'-knee'),jnt(V,s+'-ankle'); sg=1 if k==0 else -1
        J[k]=[sh,el,ha,hip,kn,an]
    M=[(np.eye(3),np.zeros(3)) for _ in range(13)]
    NJ={}
    for k in(0,1):
        sg=1 if k==0 else -1; sh,el,ha,hip,kn,an=J[k]
        R1=between(el-sh,np.array([sg*0.17,-1,-0.03])); R2=between(ha-el,np.array([sg*0.03,-1,0.10])); 
        nel=sh+R1@(el-sh); tw=rot(np.array([0,1.,0]),-sg*1.25); R2=tw@R2
        M[9+k]=(R1,sh-R1@sh); M[11+k]=(R2,nel-R2@el)
        nk0=np.array([hip[0]*0.93,0,0]); L1=between(kn-hip,np.array([-sg*0.02,-1,0.0])); nk=hip+L1@(kn-hip)
        L2=between(an-kn,np.array([-sg*0.01,-1,-0.02])); na=nk+L2@(an-kn); L3=rot(np.array([0,1.,0]),-sg*0.12)
        M[3+k]=(L1,hip-L1@hip); M[5+k]=(L2,nk-L2@kn); M[7+k]=(L3,na-L3@an)
        NJ[k]=[sh,nel,nel+R2@(ha-el),hip,nk,na]
    A=sum(BW[:,b,None,None]*M[b][0][None] for b in range(13)); T=sum(BW[:,b,None]*M[b][1][None] for b in range(13))
    P=np.einsum('nij,nj->ni',A,V)+T; DA=np.einsum('nij,nj->ni',A,DA); DB=np.einsum('nij,nj->ni',A,DB)
    nk_=jnt(V,'neck')[1]; near=(abs(P[:,1]-nk_-0.3*K)<0.15)&(BW[:,2]>0.5); fade=np.clip((P[:,1]-(nk_-0.1*K))/(0.9*K),0,1)*(BW[:,2]>0.3); fade=(fade*fade*(3-2*fade))[:,None]
    DA=(DA-DA[near].mean(0))*fade; DB=(DB-DB[near].mean(0))*fade
    neck,head=jnt(V,'neck'),jnt(V,'head'); eyeL=jnt(V,'l-eye')
    hw_=np.zeros(N); fw_=np.zeros(N)
    for n,v in RAW.items():
        if n.startswith(('wrist','finger','metacarpal')): hw_+=v
        if n.startswith(('finger2','finger3','finger4','finger5')): fw_+=v
    for k in(0,1):
        m=(hw_>0.02)&((P[:,0]>0)==(k==0)); wr=NJ[k][2].copy(); I=np.where(m&(hw_>0.5))[0]; top_=P[I][P[I][:,1]>np.quantile(P[I][:,1],.9)].mean(0); D_=P-top_
        X=P[I]-P[I].mean(0); X=X[:, [0,2]]; ev,evec=np.linalg.eigh(X.T@X); ax_=np.array([evec[0,1],0,evec[1,1]])
        down=np.clip(-D_[:,1]/1.6,0,1); sq=(1-0.42*down)[:,None]*(hw_[:,None]); al=(D_@ax_)[:,None]*ax_[None]
        Pn=P-al*(1-(1-0.42*down))[:,None]*hw_[:,None]; Pn=top_+(Pn-top_)*(1-0.10*hw_[:,None])
        sg=1 if k==0 else -1; bend=np.clip((-D_[:,1]-0.95)/0.9,0,1)**1.3*fw_; Pn[:,0]-=sg*bend*0.42; Pn[:,1]+=bend*0.16
        P=np.where(m[:,None],Pn,P)
    ut0,lt0=P[ids(F['helper-upper-teeth'])],P[ids(F['helper-lower-teeth'])]; my0=(ut0[:,1].min()+lt0[:,1].max())/2
    sm=np.exp(-((abs(P[:,0])-0.27)/0.10)**2-((P[:,1]-my0)/0.13)**2)*(P[:,2]>0.7); P[:,1]+=sm*0.045; P[:,2]-=sm*0.01
    body=F['body']; tights=F['helper-tights']; nb=normals(P,body); nt=normals(P,tights)
    dom=BW.argmax(1); hipY=NJ[0][3][1]; shY=NJ[0][0][1]; kneeY=NJ[0][4][1]; ankY=NJ[0][5][1]; waist=hipY+1.25*K
    MO=[]; out=[]  # (P,T,part,tone per vert,bone source ids)
    kd=KDTree(N); [kd.insert(P[i],i) for i in range(N)]; kd.balance()
    def emit(Q,T,part,tone=None,src=None,bones=None):
        if src is not None:
            ks=KDTree(len(src[1])); [ks.insert(src[0][i],int(i)) for i in src[1]]; ks.balance(); near=np.array([ks.find(q)[1] for q in Q]); bones=BW[near].copy()
            if part=='trousers': bones[:,9:]=0; bones[:,1]=0; bones[bones.sum(1)<1e-6,0]=1
            if part=='top': bones[:,3:9]*=0.5
            bones/=bones.sum(1,keepdims=True)
        near=np.array([kd.find(q)[1] for q in Q]) if bones is None else None
        nn_=np.array([kd.find(q)[1] for q in Q]); far=np.array([kd.find(q)[2] for q in Q]); fm=(part not in('bag','case'))[...,None] if False else (0.0 if part in('bag','case') else 1.0)
        MO.append((DA[nn_]*fm,DB[nn_]*fm)); out.append((Q,T,part,np.ones((len(Q),3)) if tone is None else tone,bones if bones is not None else BW[near]))
    # --- skin: head and neck, hands
    armw=BW[:,11]+BW[:,12]; hand=np.zeros(N)
    for n,v in RAW.items():
        if n.startswith(('wrist','finger','metacarpal')): hand+=v
    collar=neck[1]-0.6*K
    keepH=[q for q in body if all((P[i,1]>collar and abs(P[i,0])<1.15*max(K,.8) and BW[i,9]+BW[i,10]+armw[i]<0.4) for i in q)]
    ut,lt=P[ids(F['helper-upper-teeth'])],P[ids(F['helper-lower-teeth'])]; my=(ut[:,1].min()+lt[:,1].max())/2; tz=max(ut[:,2].max(),lt[:,2].max())
    from mathutils.bvhtree import BVHTree
    bvh=BVHTree.FromPolygons([tuple(p) for p in P],body)
    def cav(q):
        c=P[q].mean(0)
        if not(abs(c[0])<0.55 and lt[:,1].min()-0.25<c[1]<ut[:,1].max()+0.15 and 0.0<c[2]): return False
        m=nb[q].mean(0); m/=np.linalg.norm(m); return bvh.ray_cast(tuple(c+m*0.01),tuple(m),1.6)[0] is not None
    # no inside of the mouth
    keepH=[q for q in keepH if not cav(q)]
    # Under the clothes, tucked in: no skin or waistband through a top.
    PH=P-nb*(0.13*np.clip((neck[1]-0.05*K-P[:,1])/(0.25*K),0,1))[:,None]
    Q,T=reduce(PH,keepH,L(1500))
    tone=np.ones((len(Q),3)); e=eyeL
    lip=np.zeros(N)
    for n,v in RAW.items():
        if n.startswith(('oris03','oris04','oris05','oris06','oris07','oris01','oris02')): lip+=v
    # landmarks: the lips sit where the two rows meet, about 0.62 below the eyes
    for i,q in enumerate(Q):
        x,y,z=abs(q[0]),q[1],q[2]
        if z<0.5: continue
        pass
    HEAD=(Q,T,tone)
    emit(Q,T,'skin',tone)
    hd=[q for q in body if all(hand[i]+RAW['lowerarm02.L'][i]+RAW['lowerarm02.R'][i]>0.35 for i in q)]
    for s in(1,-1):
        Q,T=reduce(P,[q for q in hd if P[q[0],0]*s>0],L(230)); Bn=np.zeros((len(Q),13)); Bn[:,11 if s>0 else 12]=1; emit(Q,T,'skin',bones=Bn)
    for nme in('helper-l-eye','helper-r-eye'):
        Q,T=reduce(P,F[nme],L(56)); c=Q.mean(0); f=(Q-c); rr=np.linalg.norm(f,axis=1).max()
        d=np.hypot(f[:,0],f[:,1])/rr; tn=np.where((d<0.62)[:,None]&(f[:,2]>0)[:,None],[[0.16,0.11,0.08]],[[0.70,0.68,0.66]]); emit(Q,T,'eye',tn)
    # --- cloth
    loose=0.085 if sex=='male' else 0.07
    C=P+nt*loose; C=smooth(C,tights,14 if sex=='male' else 9,0.5); C=C+normals(C,tights)*(loose*0.9)
    cut=lambda i:C[i,1]
    legw=BW[:,3:9].sum(1)
    top=[q for q in tights if np.mean([C[i,1] for i in q])>hipY+0.05 or BW[q,9:].sum()/len(q)>0.5]
    top=[q for q in top if np.mean(hand[q])<0.92 and np.mean([C[i,1] for i in q])<neck[1]+0.12*K]
    CT=C.copy()
    # the jacket hangs: below the chest it follows the widest part, not the waist
    b0=(BW[:,9:].sum(1)<0.4); chestY=shY-1.3*K
    prof={}
    for i in ids(top):
        if b0[i] and CT[i,1]<chestY:
            k=(chestY-CT[i,1])/(chestY-hipY); f=1+ (0.10 if sex=='male' else 0.03)*min(1,k); CT[i,0]*=f; CT[i,2]=(CT[i,2]-0.1)*(1+0.10*min(1,k))+0.1
    ce={}
    for q in top:
        for k in range(len(q)): t_=tuple(sorted((q[k-1],q[k]))); ce[t_]=ce.get(t_,0)+1
    rim=[i for i in {i for t_,c in ce.items() if c==1 for i in t_} if CT[i,1]>neck[1]-0.35*K and abs(CT[i,0])<1.2]
    CT[rim,1]=neck[1]+0.10*K+0.10*K*np.clip(-(CT[rim,2]-0.1),-.8,.8)
    hm=ids(top); hm=hm[b0[hm]&(CT[hm,1]<hipY+0.28*K)]; CT[hm,1]=hipY+0.02
    Q,T=reduce(CT,top,L(960)); emit(Q,T,'top',src=(CT,ids(top)))
    leg=[q for q in tights if np.mean([C[i,1] for i in q])<waist-0.3 and BW[q,9:].sum()/len(q)<0.3 and np.mean([C[i,1] for i in q])>ankY-0.05]
    CL=C.copy()
    for k in(0,1):
        hip,kn,an=NJ[k][3:]; m=(BW[:,3+k]+BW[:,5+k]+BW[:,7+k]>0.5)
        for i in ids(leg):
            if not m[i] or C[i,1]>hip[1]-1.2*K: continue
            y=C[i,1]; c=(kn+(hip-kn)*(y-kn[1])/(hip[1]-kn[1])) if y>kn[1] else (an+(kn-an)*(y-an[1])/(kn[1]-an[1]))
            d=np.array([C[i,0]-c[0],C[i,2]-c[2]]); r=np.linalg.norm(d); want=(0.92 if y>kn[1] else 0.80) if sex=='male' else (0.78 if y>kn[1] else 0.62)
            want*=max(K,.72)
            t=0.65*max(0,min(1,(hip[1]-1.2*K-y)/(1.5*K))); nr=max(r,0)*(1-t)+max(r,want)*t; d*=nr/max(r,1e-6); CL[i,0]=c[0]+d[0]; CL[i,2]=c[2]+d[1]
    hm=ids(leg); hm=hm[CL[hm,1]<ankY+0.12]; CL[hm,1]=ankY-0.10
    CL=CL-normals(CL,tights)*(0.16*np.clip((CL[:,1]-hipY-0.02)/(0.2*K),0,1))[:,None]
    Q,T=reduce(CL,leg,L(780)); emit(Q,T,'trousers',src=(CL,ids(leg)))
    # --- shoes: a hull round each foot
    for k in(0,1):
        f=ids([q for q in body if all(BW[i,7+k]>0.5 for i in q)]); pts=P[f]; pts=pts[pts[:,1]<ankY+0.12]
        c=pts.mean(0); s=np.array([1.12,1.1,1.07]); pts=(pts-c)*s+c; pts=np.vstack([pts]); lo=pts[:,1].min(); 
        me=bpy.data.meshes.new('h'); me.from_pydata([tuple(p) for p in pts],[],[]); import bmesh
        bm=bmesh.new(); bm.from_mesh(me); r=bmesh.ops.convex_hull(bm,input=bm.verts); 
        bmesh.ops.delete(bm,geom=[v for v in bm.verts if not v.link_faces],context='VERTS'); bmesh.ops.triangulate(bm,faces=bm.faces)
        bm.verts.index_update(); HQ=np.array([v.co[:] for v in bm.verts]); HT=[[v.index for v in x.verts] for x in bm.faces]; bm.free()
        Q,T=reduce(HQ,HT,L(130)); tn=np.where((Q[:,1]<lo+0.24)[:,None],[[2.2,2.2,2.15]],[[1,1,1]]); B=np.zeros((len(Q),13)); B[:,7+k]=1; emit(Q,T,'shoes',tn,bones=B)
    # --- hair
    HS=max(0.9,min(1.0,K+0.3))
    hc=np.array([0,e[1]+0.25,0.35]); 
    def scalp(q,front,side):
        c=P[q].mean(0); x,y,z=abs(c[0]),c[1],c[2]
        line=e[1]+front if z>0.75 else e[1]+side+(front-side)*max(0,(z-0.45)/0.3) if z>0.1 else e[1]+side-(0.1-z)*0.75
        return y>line
    ear=np.zeros(N)
    capA=[q for q in F['body'] if all(BW[i,2]>0.6 for i in q) and scalp(q,0.60 if kind=='male' else 0.56,0.22 if kind=='male' else 0.05) and not(abs(P[q].mean(0)[0])>0.80 and P[q].mean(0)[1]<e[1]+0.33 and 0<P[q].mean(0)[2]<0.6)]
    H=P.copy(); up=np.clip((P[:,1]-e[1]-0.2)/1.0,0,1); 
    ce={}
    for q in capA:
        for k in range(len(q)): t_=tuple(sorted((q[k-1],q[k]))); ce[t_]=ce.get(t_,0)+1
    edge=np.array(sorted({i for t_,c in ce.items() if c==1 for i in t_})); ke=KDTree(len(edge)); [ke.insert(P[i],i) for i in edge]; ke.balance()
    ed=np.zeros(N)
    for i in ids(capA): ed[i]=min(1,ke.find(P[i])[2]/0.38)
    ed=ed*(2-ed); H=P+nb*(-0.02+(0.09+0.15*up)*ed)[:,None]
    rng=np.random.default_rng(3)
    Q,T=reduce(H,capA,L(380)); tn=np.ones((len(Q),3))*(0.8+0.4*rng.random((len(Q),1))); Bh=np.zeros((len(Q),13)); Bh[:,2]=1; emit(Q,T,'hairA',tn,bones=Bh)
    # B: long hair (woman) or a fuller cut (man)
    if kind!='male':
        # a sheet from the crown down the back to the shoulder blades
        ring=[];th=np.linspace(-1.75,1.75,15 if lod>=1 else 9); ys=np.linspace(0,1,9 if lod>=1 else 6)
        HP=[];HTt=[]
        topy=e[1]+1.12*HS; boty=neck[1]-0.9
        for r_,u in enumerate(ys):
            y=topy+(boty-topy)*u
            for a in th:
                rad=1.0*np.sin(min(1,u*2.6+0.30)*np.pi/2)
                x=np.sin(a)*rad*(0.93 if u<0.6 else 0.93+0.25*(u-0.6)); z=0.30-np.cos(a)*rad*1.02-(0.25*(u-0.5) if u>0.5 else 0)
                if abs(a)>1.5 and u>0.55: z+=0.05
                HP.append([x*1.06,y+0.06*np.sin(a*9),z])
        n=len(th)
        for i in range(len(ys)-1):
            for j in range(n-1): HTt+= [[i*n+j,(i+1)*n+j,(i+1)*n+j+1],[i*n+j,(i+1)*n+j+1,i*n+j+1]]
        LP=np.array(HP); q2=[list(t) for t in HTt]
        off=len(Q); QB=np.vstack([Q,LP]); TB=[list(t) for t in T]+[[a+off for a in t] for t in q2]
        tb=np.vstack([tn,np.repeat((0.75+0.45*rng.random((n,1)))[None],len(ys),0).reshape(-1,1)*np.ones((1,3))]); Bb=np.zeros((len(QB),13)); Bb[:,2]=1
        u=np.clip((neck[1]+0.25-QB[:,1])/0.9,0,1); u[:off]=0; Bb[:,2]=1-u*0.8; Bb[:,1]=u*0.8
        emit(QB,TB,'hairB',tb,bones=Bb)
    else:
        H2=P+nb*(-0.02+(0.10+0.42*up**1.2)*ed)[:,None]; Q2,T2=reduce(H2,capA,L(380)); B=np.zeros((len(Q2),13)); B[:,2]=1
        emit(Q2,T2,'hairB',np.ones((len(Q2),3))*(0.75+0.5*rng.random((len(Q2),1))),bones=B)
    H3=P+nb*0.16; H3=smooth(H3,capA,6,0.5); hat=[q for q in capA if P[q].mean(0)[1]>e[1]+0.55]; Q3,T3=reduce(H3+nb*0.05,hat,L(200)); B=np.zeros((len(Q3),13)); B[:,2]=1
    emit(Q3,T3,'beanie',np.where((Q3[:,1]<e[1]+0.85)[:,None],[[0.8]*3],[[1.05]*3]),bones=B)
    # --- coat skirt / a skirt, from the skirt helper
    sk=F['helper-skirt']; S=P.copy(); lowc=kneeY+0.3*K
    # sampled as rings round the hips instead of the full-length helper
    HP=[];TT=[];n=16 if lod>=1 else 10;rows=6 if lod>=1 else 4; cx=np.array([0,0,0.12]); wv=ids(top); 
    hipsP=CL[ids(leg)]; hp=hipsP[abs(hipsP[:,1]-hipY)<0.35]; rx=abs(hp[:,0]).max()+0.18; rz=(hp[:,2].max()-hp[:,2].min())/2+0.16; cz=(hp[:,2].max()+hp[:,2].min())/2
    for r_ in range(rows):
        u=r_/(rows-1); y=waist-0.1+(lowc-waist)*u; fl=0.93+0.10*min(1,u*3)+0.20*u
        for j in range(n):
            a=j/n*2*np.pi; HP.append([np.sin(a)*rx*fl,y,cz+np.cos(a)*rz*fl])
    for i in range(rows-1):
        for j in range(n):
            a,b,c,d=i*n+j,(i+1)*n+j,(i+1)*n+(j+1)%n,i*n+(j+1)%n; TT+=[[a,b,c],[a,c,d]]
    HP=np.array(HP); B=np.zeros((len(HP),13))
    for i,p in enumerate(HP):
        u=np.clip((hipY+0.2-p[1])/(hipY-lowc),0,1); l=np.clip(p[0]/rx*1.2+0.5,0,1); B[i,0]=1-u*0.9; B[i,3]=u*0.9*l; B[i,4]=u*0.9*(1-l)
    emit(HP,TT,'coat',bones=B)
    # --- bag in the right hand, suitcase behind (box, handle)
    def box(c,s):
        c=np.array(c);s=np.array(s)/2; pts=[];tr=[]
        for ax in range(3):
            for sg in(-1,1):
                o=len(pts); u,v=(ax+1)%3,(ax+2)%3
                for a,b in((-1,-1),(1,-1),(1,1),(-1,1)):
                    p=np.zeros(3);p[ax]=sg;p[u]=a;p[v]=b;pts.append(c+p*s)
                tr+= [[o,o+1,o+2],[o,o+2,o+3]] if sg>0 else [[o,o+2,o+1],[o,o+3,o+2]]
        return np.array(pts),tr
    handR=P[ids([q for q in hd if P[q[0],0]<0])].mean(0)
    Q,T=box(handR+[-0.05,-2.35,0],[1.0,2.8,3.0]); q1,t1=box(handR+[-0.05,-0.6,0],[0.1,0.9,0.08+1.0]); 
    Q=np.vstack([Q,q1]);T=T+[[a+24 for a in t] for t in t1]; B=np.zeros((len(Q),13));B[:,12]=1; emit(Q,T,'bag',np.vstack([np.ones((24,3)),np.ones((24,3))*0.6]),bones=B)
    gy=out[4][0][:,1].min() if False else min(o[0][:,1].min() for o in out if o[2]=='shoes')
    Q,T=box([handR[0]-0.3,gy+3.2,-4.4],[2.6,5.4,3.9]); q1,t1=box([handR[0]-0.3,gy+7.0,-5.3],[1.5,2.6,0.15]); Q=np.vstack([Q,q1]);T=T+[[a+24 for a in t] for t in t1]
    B=np.zeros((len(Q),14));B[:,13]=1; emit(Q,T,'case',np.vstack([np.ones((24,3)),np.ones((24,3))*0.5]),bones=B)
    # --- pack
    H=max(o[0][:,1].max() for o in out if o[2] in('skin',))-gy; H=dict(male=1.77,female=1.66,child=1.22)[kind]/H
    jt=dict(hipY=hipY,neck=neck,spine=np.array([0,waist-0.4,0.0]))
    joints=[np.array([0,hipY+0.35,0.05]),np.array([0,hipY+0.9,0.0]),neck+np.array([0,0.35,0.05])]+[NJ[k][3] for k in(0,1)]+[NJ[k][4] for k in(0,1)]+[NJ[k][5] for k in(0,1)]+[NJ[k][0] for k in(0,1)]+[NJ[k][1] for k in(0,1)]
    sc=lambda p:(np.asarray(p)-[0,gy,0.0])*H
    VP=[];VN=[];MA=[];MB=[];INF=[];TON=[];IX=[];o0=0;cnt={}
    for (Q,T,part,tn,B),(ma,mb) in zip(out,MO):
        MA.append(ma*H); MB.append(mb*H)
        T=[t for t in T]; nn=np.zeros_like(Q)
        for t in T: c=np.cross(Q[t[1]]-Q[t[0]],Q[t[2]]-Q[t[0]]); nn[t]+=c
        nn/=np.maximum(np.linalg.norm(nn,axis=1,keepdims=True),1e-9)
        B=np.pad(B,((0,0),(0,14-B.shape[1]))); two=np.argsort(-B,axis=1)[:,:2]; w0=B[np.arange(len(B)),two[:,0]]; w1=B[np.arange(len(B)),two[:,1]]; w=w0/np.maximum(w0+w1,1e-9)
        VP.append(sc(Q)); VN.append(nn); TON.append(np.clip(tn*85,0,255)); INF.append(np.column_stack([np.full(len(Q),PART[part]),two[:,0],two[:,1],w*255])); IX+= [[a+o0 for a in t] for t in T]; o0+=len(Q); cnt[part]=cnt.get(part,0)+len(T)
    print(kind,'verts',o0,'tris',len(IX),cnt)
    return dict(P=np.vstack(VP),N=np.vstack(VN),I=np.vstack(INF),T=np.vstack(TON),A=np.vstack(MA),B=np.vstack(MB),X=np.array(IX),J=[[round(float(c),4) for c in sc(j)] for j in joints],E=[round(float(c),4) for c in sc(e)]+[round(float((my-gy)*H),4),round(float(tz*H),4),round(float(H),5),round(float((hipY-gy)*H),4),round(float((shY-gy)*H),4),round(float((neck[1]-gy)*H),4),round(float((waist-gy)*H),4)])
LOD=float(sys.argv[2]); ppl=[person(k,LOD) for k in('female','male','child')]; print('largest morph (m)',max(abs(p[k]).max() for p in ppl for k in 'AB'))
meta=[];blob=b''
for p in ppl:
    n=len(p['P']); m=dict(v=n,i=int(p['X'].size),joints=p['J'],marks=p['E'],at=len(blob)); q=np.round(p['P']*8192).astype('<i2'); assert abs(p['P']).max()<3.9
    b=np.column_stack([q,np.zeros(n,'<i2')]).astype('<i2').tobytes()+np.column_stack([np.round(p['N']*127),np.zeros(n)]).astype('i1').tobytes()+np.round(p['I']).astype('u1').tobytes()+np.column_stack([np.round(p['T']),np.zeros(n)]).astype('u1').tobytes()+b''.join(np.column_stack([np.clip(np.round(p[k]*2540),-127,127),np.zeros(n)]).astype('i1').tobytes() for k in 'AB')+p['X'].astype('<u2').tobytes()
    b+=b'\0'*(-len(b)%4); blob+=b; meta.append(m)
h=json.dumps(dict(format=1,credit='MakeHuman base mesh, CC0 1.0',people=meta)).encode(); h+=b' '*(-(len(h)+4)%4)
open(sys.argv[1],'wb').write(struct.pack('<I',len(h))+h+blob); print(len(h)+len(blob),'bytes')
np.savez('/tmp/ppl.npz',**{f'{k}{i}':np.array(v) for i,p in enumerate(ppl) for k,v in p.items()})
