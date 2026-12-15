import numpy as np, sys
r,l,j,ke,kt,b,tl,v = 0.5,0.05,2e-4,0.05,0.05,1e-5,0.02,12.0
A=np.array([[-r/l,-ke/l],[kt/j,-b/j]]); B=np.array([v/l,-tl/j])
print("eig", np.linalg.eigvals(A))
# augmented matrix exponential via scaling-and-squaring Taylor (independent of eigen decomposition)
def expm(M):
    n=np.linalg.norm(M,1); s=max(0,int(np.ceil(np.log2(n)))+1); X=M/2**s; E=np.eye(len(M)); T=np.eye(len(M))
    for k in range(1,30): T=T@X/k; E=E+T
    for _ in range(s): E=E@E
    return E
for line in open(sys.argv[1]):
    if not line.startswith("UNDER"): continue
    _,dt,t,i,w=line.split(); t=float(t); i=float(i); w=float(w)
    M=np.zeros((3,3)); M[:2,:2]=A; M[:2,2]=B; x=expm(M*t)@np.array([0,0,1.0])
    print(f"dt={dt:>6} t={t:<6} i_err={abs(i-x[0]):.3e} w_err={abs(w-x[1]):.3e} rel_w={abs(w-x[1])/abs(x[1]):.2e} (w_ref={x[1]:.6f})")
