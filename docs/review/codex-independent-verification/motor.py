"""Independent closed form of a driven two-state system. Run from LES root."""
import json, math, subprocess
# A=[[-200,-5],[50,-0.1]], u=(1200, -1000*T).
# w solves w''+200.1w'+270w = 60000-200000*T.
for torque in (0, .05, .30, .35):
    w_inf = (60000-200000*torque)/270
    p,q = [(-200.1 + sign*math.sqrt(200.1**2-1080))/2 for sign in (1,-1)]
    a=(-1000*torque + q*w_inf)/(p-q)
    b=-w_inf-a
    lines=subprocess.check_output(['engines/motor/target/release/les-motor-run','ref','12','255',str(torque),'2'],text=True)
    err=[0.,0.]
    for line in lines.splitlines():
        row=json.loads(line)
        t=int(row['timeNs'])*1e-9
        w=w_inf+a*math.exp(p*t)+b*math.exp(q*t)
        dw=p*a*math.exp(p*t)+q*b*math.exp(q*t)
        i=(dw+.1*w+1000*torque)/50
        if row['channelId']=='motor.current': err[0]=max(err[0],abs(row['value']-i))
        if row['channelId']=='motor.rpm': err[1]=max(err[1],abs(row['value']*math.pi/30-w))
    print(torque,len(lines.splitlines()),err)
    assert len(lines.splitlines())==603 and max(err)<1e-8
