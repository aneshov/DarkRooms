"""The Symbiote's greatsword set, animated in Blender on her own rig.

    Blender -b --factory-startup -P scripts/blender/symbiote_swings.py -- assets/models/ps2_symbiote_anime_rigged.glb out.glb [out.blend]

Keys describe her body and the path of the sword (where the sword hand holds it, which way the blade points). Every
frame, both palms are then solved onto the handle with the wrists as near neutral as the pose allows, so the hands
never leave it. Space: +X her left, +Y up, +Z forward, metres. symbiote_grip.json is how each closed hand holds a
handle, read from the game (weapon-grip.js, gripHand).
"""
import bpy, sys, json, os
import numpy as np
from mathutils import Matrix, Quaternion, Vector
A = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT, BLEND = A[0], A[1], (A[2] if len(A) > 2 else None)
G = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'symbiote_grip.json')))
FPS, SPACING, REACH_TIP, v = 60, 0.216, 1.75, lambda *a: np.array(a, float)
N = lambda a: a / max(1e-9, np.linalg.norm(a))
def rot(axis, deg):
    x, y, z = N(np.array(axis, float)); a = np.radians(deg); c, s, t = np.cos(a), np.sin(a), 1 - np.cos(a)
    return np.array([[t*x*x+c, t*x*y-s*z, t*x*z+s*y], [t*x*y+s*z, t*y*y+c, t*y*z-s*x], [t*x*z-s*y, t*y*z+s*x, t*z*z+c]])
def between(a, b):
    a, b = N(a), N(b); d = np.clip(a @ b, -1, 1); ax = np.cross(a, b)
    if np.linalg.norm(ax) < 1e-7:
        if d > 0: return np.eye(3)
        ax = np.cross(a, v(1, 0, 0) if abs(a[0]) < .9 else v(0, 1, 0))
    return rot(ax, np.degrees(np.arccos(d)))
def angle(R): return np.degrees(np.arccos(np.clip((np.trace(R) - 1) / 2, -1, 1)))
def partial(R, k, cap=360):
    q = Matrix(R.tolist()).to_quaternion(); ax, a = q.to_axis_angle()
    if a > np.pi: a -= 2 * np.pi
    d = np.degrees(a) * k; d = max(-cap, min(cap, d)); return rot(ax, d) if abs(d) > 1e-6 else np.eye(3)
def twist(R, axis):
    q = Matrix(R.tolist()).to_quaternion(); d = Vector((q.x, q.y, q.z)).dot(Vector(axis)); t = Quaternion((q.w, *(axis * d)))
    if t.magnitude < 1e-6: return np.eye(3)
    t.normalize(); return np.array(t.to_matrix())

bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=SRC)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE'); arm.animation_data_clear()
MW = arm.matrix_world.copy(); C = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)  # Blender world to game space
P = {b.name: C @ np.array(MW @ b.head_local) for b in arm.data.bones}
grip = {}
for s, n in (('R', 'RightHand'), ('L', 'LeftHand')):
    B = np.array(G[s]['bind']).reshape(4, 4).T[:3, :3]
    grip[s] = (B @ np.array(G[s]['centre']), N(B @ np.array(G[s]['shaft'])))

def yaw(d): return rot((0, 1, 0), d)
def ypr(y, p, r): return yaw(y) @ rot((1, 0, 0), p) @ rot((0, 0, 1), r)
STEP = 6
SWIVELS = np.arange(-180, 180, STEP)
POLE = {'R': N(v(-.6, -.6, -.45)), 'L': N(v(.65, -.65, -.1))}
def frame(u, h):
    u = N(u); h = N(h - u * (h @ u)); return np.stack([u, h, np.cross(u, h)], 1)
# An arm's anatomy, from the T-pose (palms down, thumbs forward): the axis the elbow folds about, and which way a roll of
# the forearm turns the palm up. From there a forearm turns about 150 degrees that way and hardly any the other.
HINGE = {s: N(np.cross(P[('Right' if s == 'R' else 'Left') + 'ForeArm'] - P[('Right' if s == 'R' else 'Left') + 'Arm'], v(0, 0, 1))) for s in 'RL'}
SUPINE = {'R': 1, 'L': -1}
def signed(R, ax):
    q = Matrix(R.tolist()).to_quaternion(); a = np.degrees(2 * np.arctan2(Vector((q.x, q.y, q.z)).dot(Vector(ax)), q.w)); return (a + 180) % 360 - 180
def arm_options(side, D, J, point, d, swivels=SWIVELS):
    """Every way to hold the handle there: one solution per elbow swivel, with how hard each is on the wrist."""
    pre = 'Right' if side == 'R' else 'Left'; centre, shaft = grip[side]
    sh, up, lo, ha = pre + 'Shoulder', pre + 'Arm', pre + 'ForeArm', pre + 'Hand'
    chest = D['Spine']; base = J['Spine'] + chest @ (P[sh] - P['Spine'])
    Dc = partial(between(chest @ (P[up] - P[sh]), point - base), .25, 26) @ chest; S = base + Dc @ (P[up] - P[sh])
    la, lb = np.linalg.norm(P[lo] - P[up]), np.linalg.norm(P[ha] - P[lo]); out = []
    for a in swivels:
        W = point.copy()
        for _ in range(8):
            l = W - S; dist = np.linalg.norm(l); u = N(l); m = min(max(dist, abs(la - lb) + .02), (la + lb) * .998)
            x = (la*la - lb*lb + m*m) / (2*m); h = np.sqrt(max(0, la*la - x*x))
            o = POLE[side] - u * (POLE[side] @ u); o = rot(u, a) @ N(o if np.linalg.norm(o) > 1e-4 else np.cross(u, v(0, 1, 0)))
            E = S + u * x + o * h; W2 = S + u * m
            h_ = np.cross(o, u)                                              # the elbow folds on its own hinge, never against it
            Du = frame(E - S, h_) @ frame(P[lo] - P[up], HINGE[side]).T; Df = frame(W2 - E, h_) @ frame(P[ha] - P[lo], HINGE[side]).T
            T = between(Df @ shaft, d); Dh = T @ Df; W = point - Dh @ centre
        ax = N(W2 - E); R = twist(T, ax); bend, roll = angle(T @ R.T), signed(R, ax) * SUPINE[side]; miss = np.linalg.norm(W2 + Dh @ centre - point)
        trunk = max(0, .13 - np.linalg.norm((E - (J['Spine01'] + D['Spine01'] @ v(0, .05, 0)))[[0, 2]]))   # elbows stay out of the ribs
        turn = abs(signed(Du @ (between(Dc @ (P[lo] - P[up]), E - S) @ Dc).T, N(E - S)))          # how far the shoulder is screwed round
        fold = np.degrees(np.arccos(np.clip(N(E - S) @ N(W2 - E), -1, 1))); high = max(0, (E[1] - S[1]) - .06)
        cost = (max(0, bend - 32) / 11) ** 2 + (max(0, roll - 115, -15 - roll) / 16) ** 2 + (max(0, turn - 70) / 18) ** 2 + (max(0, fold - 125) / 12) ** 2 + (high / .09) ** 2 + (miss / .006) ** 2 + (a / 75) ** 2 + (trunk / .03) ** 2
        out.append((cost, Dc, Du, Df, Dh, R, bend, roll, miss))
    return out
def put_arm(side, D, o):
    pre = 'Right' if side == 'R' else 'Left'; D[pre + 'Shoulder'], D[pre + 'Arm'], D[pre + 'Hand'] = o[1], o[2], o[4]
    D[pre + 'ForeArm'] = partial(o[5], .5) @ o[3]                            # half the roll shows at the elbow, half at the wrist
def smooth_path(options, loop=False):
    """The cheapest run of elbow swivels through every frame, turning no faster than an arm does."""
    n = len(SWIVELS); C = np.array([[o[0] for o in f] for f in options]); C = np.minimum(C, 4000)
    k = np.arange(n); gap = np.abs(k[:, None] - k[None, :]); gap = np.minimum(gap, n - gap) * STEP; move = (gap / (16.0 * 30 / FPS)) ** 2
    T, B = C[0].copy(), []
    for f in range(1, len(C)): m = T[:, None] + move; B.append(m.argmin(0)); T = m.min(0) + C[f]
    path = [int(T.argmin())]
    for b in reversed(B): path.append(int(b[path[-1]]))
    return np.unwrap(np.radians(SWIVELS[path[::-1]].astype(float)))
def soften(ang, loop, cost):
    """Round the path off, frame by frame, only where that does not cost the grip anything."""
    for _ in range(4):
        for f in range(len(ang)):
            if not loop and f in (0, len(ang) - 1): continue
            m = (ang[f - 1] + ang[(f + 1) % len(ang)]) / 2
            for k in (.5, .25):
                if cost(f, np.degrees(ang[f] + (m - ang[f]) * k)) <= cost(f, np.degrees(ang[f])) + 1.5: ang[f] += (m - ang[f]) * k; break
    return np.degrees(ang)
def solve_leg(pre, D, J, foot):
    x, z, fy, lift, pitch = foot; up, lo, fo = pre + 'UpLeg', pre + 'Leg', pre + 'Foot'
    S = J['Hips'] + D['Hips'] @ (P[up] - P['Hips']); F = v(x, P[fo][1] + lift + .11 * np.sin(np.radians(max(0, pitch))), z)
    la, lb = np.linalg.norm(P[lo] - P[up]), np.linalg.norm(P[fo] - P[lo]); l = F - S; m = min(np.linalg.norm(l), (la + lb) * .999); u = N(l)
    k = (la*la - lb*lb + m*m) / (2*m); h = np.sqrt(max(0, la*la - k*k)); o = yaw(fy) @ v(0, 0, 1); o = N(o - u * (o @ u)); E = S + u * k + o * h
    Du = between(D['Hips'] @ (P[lo] - P[up]), E - S) @ D['Hips']; Dl = between(Du @ (P[fo] - P[lo]), S + u * m - E) @ Du
    D[up], D[lo], D[fo] = Du, Dl, yaw(fy) @ rot((1, 0, 0), pitch); D[pre + 'ToeBase'] = yaw(fy) @ rot((1, 0, 0), pitch * .25)

HIP = P['Hips'].copy()
def pose(k, t):
    """k: one frame of channels. Returns world turns from the bind pose and the joints."""
    D, J = {}, {}; hx, hy, hz = k['hip']; J['Hips'] = HIP + v(hx, hy, hz)
    D['Hips'] = ypr(*k['hipr']); y, p, r = k['spine']; par = 'Hips'
    for i, b in enumerate(('Spine02', 'Spine01', 'Spine')):
        J[b] = J[par] + D[par] @ (P[b] - P[par]); f = (i + 1) / 3
        hy_, hp_, hr_ = k['hipr']; D[b] = ypr(hy_ + (y - hy_) * f, hp_ + (p - hp_) * f, hr_ + (r - hr_) * f); par = b
    ly, lp = k['look']; D['neck'] = ypr(ly * .6 + y * .4, lp * .5 + p * .5, r * .4); D['Head'] = ypr(ly, lp, r * .15)
    d = N(np.array(k['dir'])); gp = np.array(k['grip'], float)
    low = -(gp[1] + .03) / REACH_TIP                                       # the tip never goes under the floor
    if d[1] < low: h = N(v(d[0], 0, d[2])); d = h * np.sqrt(max(0, 1 - low*low)) + v(0, low, 0)
    fl = float(np.array(k['floor']).ravel()[0])                             # 1: the tip rests on the floor
    if fl > .01: h = N(v(d[0], 0, d[2])); y = d[1] + (low - d[1]) * min(1, fl); d = h * np.sqrt(max(0, 1 - y*y)) + v(0, y, 0)
    solve_leg('Left', D, J, k['lf']); solve_leg('Right', D, J, k['rf'])
    return D, J, gp, d

CH = ('hip', 'hipr', 'spine', 'look', 'grip', 'dir', 'lf', 'rf', 'floor')
def sample(keys, t):
    i = 0
    while i < len(keys) - 2 and t > keys[i + 1][0]: i += 1
    t0, t1 = keys[i][0], keys[i + 1][0]; u = min(1, max(0, (t - t0) / (t1 - t0))); out = {}
    for c in CH:
        a, b = np.array(keys[i][1][c], float), np.array(keys[i + 1][1][c], float)
        def tan(j):
            if j <= 0 or j >= len(keys) - 1: return np.zeros_like(a)
            p, n, m = (np.array(keys[j + q][1][c], float) for q in (-1, 1, 0)); dt0, dt1 = keys[j][0] - keys[j-1][0], keys[j+1][0] - keys[j][0]
            s0, s1 = (m - p) / dt0, (n - m) / dt1
            # weighted harmonic slope: flows through a key without overshooting it
            return np.where(s0 * s1 > 0, (dt0 + dt1) * s0 * s1 / np.where(np.abs(dt0 * s1 + dt1 * s0) < 1e-9, 1, dt0 * s1 + dt1 * s0), (s1 + s0) * .25 if c == 'dir' else 0)
        m0, m1, h = tan(i) * (t1 - t0), tan(i + 1) * (t1 - t0), u
        out[c] = (2*h**3 - 3*h**2 + 1) * a + (h**3 - 2*h**2 + h) * m0 + (-2*h**3 + 3*h**2) * b + (h**3 - h**2) * m1
    return out
def keyed(rows):
    cur, out = {}, []
    for t, ch in rows: cur = {**cur, **ch}; out.append((t, cur))
    return out

# ---- the set ------------------------------------------------------------------------------------------------------
L0, R0 = (.2, .2, 14, 0, 0), (-.2, -.24, -34, 0, 4)
GUARD = dict(hip=(.0, -.125, -.01), hipr=(-18, 8, 0), spine=(-42, 29, 0), look=(0, 4), grip=(-.21, .8, .1), dir=(-.2, -.42, -.87), lf=L0, rf=R0, floor=1)
LF_A, RF_A = (.18, -.24, 24, 0, 24), (-.17, .42, -6, 0, 0)        # the right foot has stepped through
TOP_A = dict(hip=(.03, -.15, .11), hipr=(18, 8, 0), spine=(48, 12, 6), look=(2, 2), grip=(.17, 1.22, .12), dir=(.6, .42, -.68), lf=LF_A, rf=RF_A, floor=0)
LF_B, RF_B = (.21, .42, 8, 0, 0), (-.19, -.26, -32, 0, 24)
END_B = dict(hip=(-.03, -.16, .1), hipr=(-22, 9, 0), spine=(-56, 16, -5), look=(0, 3), grip=(-.24, 1.06, .04), dir=(-.62, .2, -.76), lf=LF_B, rf=RF_B, floor=0)
CLIPS = {
 # a rising cut out of the drag: the blade is hauled off the floor and torn up across, right hip to left shoulder
 'GS_Cut': (1.3, [(0, GUARD),
   (.13, dict(hip=(-.05, -.19, -.08), hipr=(-30, 12, 0), spine=(-62, 36, 3), grip=(-.25, .82, -.02), dir=(-.28, -.4, -.87), rf=(-.18, -.18, -34, 0, 4))),
   (.22, dict(hip=(-.02, -.195, .02), hipr=(-18, 9, 0), spine=(-42, 28, 2), grip=(-.24, .84, .16), floor=.7, dir=(-.82, -.38, -.42), rf=(-.18, -.02, -24, .06, 10))),
   (.27, dict(hip=(.0, -.19, .09), hipr=(-6, 10, 0), spine=(-22, 22, 0), floor=0, grip=(-.14, .9, .34), dir=(-.82, -.28, .5), rf=(-.16, .18, -14, .07, 4))),
   (.31, dict(hip=(.01, -.18, .13), hipr=(4, 9, 0), spine=(2, 17, 0), grip=(.0, 1.02, .42), dir=(-.18, .06, .98), rf=RF_A, lf=(.16, .02, 18, 0, 6))),
   (.35, dict(hipr=(11, 6, 0), spine=(22, 12, 2), grip=(.1, 1.14, .38), dir=(.55, .4, .73))),
   (.4, dict(hipr=(15, 5, 0), spine=(36, 8, 4), grip=(.17, 1.24, .26), dir=(.88, .5, .05))),
   (.5, TOP_A), (.62, dict(hip=(.03, -.14, .1), spine=(51, 11, 7), grip=(.18, 1.25, .1), dir=(.5, .45, -.74))),
   # the weight comes down again: over and back to the drag
   (.8, dict(hip=(.0, -.125, .06), hipr=(6, 6, 0), spine=(12, 14, 1), grip=(.05, 1.12, .36), dir=(.55, .3, .78))),
   (.94, dict(hip=(-.02, -.15, .02), hipr=(-6, 8, 0), spine=(-14, 22, 0), grip=(-.14, .92, .36), dir=(-.72, -.25, .65), rf=(-.16, .12, -18, .03, 4))),
   (1.1, dict(hip=(-.01, -.15, -.02), hipr=(-18, 8, 0), spine=(-42, 28, 0), grip=(-.23, .8, .14), floor=1, dir=(-.62, -.44, -.65), rf=(-.17, -.12, -30, .01, 2), lf=L0)), (1.3, GUARD)]),
 # the blade wheels back over the left shoulder and round in one flat sweep, left to right
 'GS_Rise': (1.15, [(0, TOP_A),
   (.12, dict(hip=(.06, -.16, .06), hipr=(26, 8, 0), spine=(62, 13, 6), grip=(.2, 1.14, .04), dir=(.42, .16, -.9), lf=(.18, -.02, 20, .05, 12))),
   (.21, dict(hip=(.03, -.18, .08), hipr=(16, 8, 0), spine=(42, 13, 2), grip=(.22, 1.04, .2), dir=(.95, .0, -.3), lf=(.2, .16, 14, .05, 2))),
   (.26, dict(hip=(.01, -.195, .12), hipr=(6, 9, 0), spine=(22, 16, 0), grip=(.15, 1.0, .36), dir=(.8, -.06, .6), lf=LF_B)),
   (.3, dict(hip=(.0, -.2, .14), hipr=(-2, 9, 0), spine=(0, 17, 0), grip=(.02, .98, .44), dir=(.05, -.08, 1))),
   (.34, dict(hipr=(-9, 8, 0), spine=(-20, 16, -1), grip=(-.12, .99, .38), dir=(-.7, -.05, .7), rf=RF_B)),
   (.4, dict(hipr=(-16, 7, 0), spine=(-38, 14, -2), grip=(-.22, 1.02, .22), dir=(-.98, .06, .0))),
   (.5, END_B), (.62, dict(spine=(-59, 16, -6), hip=(-.035, -.15, .09), grip=(-.25, 1.07, .01), dir=(-.52, .2, -.83))),
   (.85, dict(hip=(-.02, -.15, .03), hipr=(-20, 7, 0), spine=(-46, 24, 0), grip=(-.24, .86, .08), floor=.6, dir=(-.3, -.28, -.91), lf=(.19, .2, 12, 0, 0), rf=(-.17, -.15, -32, 0, 4))), (1.15, GUARD)]),
 # hoisted overhead, a beat of hang, then the whole body brings it down into the floor; she wrenches it free
 'GS_Slam': (1.95, [(0, END_B),
   (.15, dict(hip=(-.03, -.12, .0), hipr=(-18, 8, 0), spine=(-40, 14, -3), look=(0, 0), grip=(-.24, 1.12, .12), dir=(-.75, .3, -.58), rf=(-.16, -.02, -24, .05, 14))),
   (.3, dict(hip=(-.01, -.05, .0), hipr=(-8, 2, 0), spine=(-16, 2, 0), look=(0, -6), grip=(-.12, 1.46, .16), dir=(-.35, .8, -.48), rf=(-.16, .1, -14, .06, 8))),
   (.42, dict(hip=(.0, -.01, -.02), hipr=(0, -5, 0), spine=(0, -13, 0), look=(0, -8), grip=(0, 1.66, .06), dir=(0, .45, -.89), rf=(-.17, .16, -10, .05, 4))),
   (.5, dict(hip=(.0, .0, -.03), hipr=(0, -6, 0), spine=(0, -16, 0), grip=(0, 1.68, .03), dir=(0, .32, -.95), rf=(-.17, .22, -8, .05, 2))),
   (.57, dict(hip=(.0, -.04, .04), hipr=(0, 2, 0), spine=(0, 2, 0), look=(0, 2), grip=(0, 1.62, .28), dir=(0, .98, .18), rf=RF_A, lf=(.18, .0, 14, 0, 8))),
   (.61, dict(hip=(.0, -.205, .13), hipr=(0, 14, 0), spine=(0, 24, 0), look=(0, 8), grip=(0, 1.3, .5), dir=(0, .42, .91), lf=(.18, -.08, 16, 0, 16))),
   (.65, dict(hip=(.0, -.3, .15), hipr=(0, 24, 0), spine=(0, 48, 0), look=(0, 12), floor=1, grip=(0, .84, .56), dir=(0, -.5, .87), lf=(.18, -.14, 18, 0, 26))),
   (.7, dict(hip=(.0, -.33, .15), spine=(0, 53, 0), grip=(0, .77, .55), dir=(0, -.5, .87))),
   (.8, dict(hip=(.0, -.315, .14), spine=(0, 50, 0), grip=(0, .79, .55))), (1.02, dict(hip=(.0, -.31, .13), spine=(0, 49, 0), look=(0, 6), grip=(0, .79, .54))),
   (1.22, dict(hip=(-.02, -.27, .06), hipr=(-8, 20, 0), spine=(-16, 40, 0), look=(0, 4), grip=(-.06, .8, .46), dir=(-.3, -.45, .84), lf=(.18, -.06, 16, 0, 14))),
   (1.45, dict(hip=(-.03, -.21, .0), hipr=(-16, 12, 0), spine=(-36, 33, 0), grip=(-.2, .8, .3), dir=(-.92, -.42, .05), rf=(-.17, .1, -16, .03, 2), lf=(.18, .06, 14, 0, 4))),
   (1.7, dict(hip=(-.01, -.155, -.02), hipr=(-18, 8, 0), spine=(-41, 28, 0), grip=(-.22, .8, .14), dir=(-.5, -.43, -.75), rf=(-.17, -.12, -30, .01, 0), lf=L0)), (1.95, GUARD)]),
 # breathing under the weight, with a slow shift of the shoulders
 'GS_Idle': (4.0, None),
}
def idle(t):
    w = 2 * np.pi * t / 4; b, s = np.sin(2 * w - .6), np.sin(w); g = {k: np.array(x, float) for k, x in GUARD.items()}
    g['hip'] = g['hip'] + v(.012 * s, -.008 + .009 * b, .004 * s); g['hipr'] = g['hipr'] + v(1.2 * s, .5 * b, .8 * s)
    g['spine'] = g['spine'] + v(1.8 * s, -1.9 * b, .9 * s); g['look'] = g['look'] + v(3 * np.sin(w - .9), 1.0 * b)
    c_ = comfortable(GUARD); g['grip'] = np.array(c_['grip']); g['dir'] = np.array(c_['dir'])
    g['grip'] = g['grip'] + v(.006 * s, .009 * b, .006 * s); return g

import random
rng = random.Random(7)
def comfortable(k):
    """Nudge a key's hand position (and the blade a little) to where both wrists and elbows are easiest."""
    def cost(gp, d):
        D, J, g_, d_ = pose({**k, 'grip': gp, 'dir': d}, 0); a = min(o[0] for o in arm_options('R', D, J, g_, d_, SWIVELS[::2])); b = min(o[0] for o in arm_options('L', D, J, g_ - d_ * SPACING, d_, SWIVELS[::2]))
        off = np.linalg.norm(gp - g0); turn = np.degrees(np.arccos(np.clip(N(d) @ d0, -1, 1))); body = J['Spine01'] + D['Spine01'] @ v(0, .0, .0)
        clear = max(0, .2 - np.linalg.norm((gp - body)[[0, 2]])) if gp[1] < body[1] + .35 else 0
        return a + b + (off / .07) ** 2 + (turn / 11) ** 2 + (clear / .04) ** 2
    g0, d0 = np.array(k['grip'], float), N(np.array(k['dir'], float)); g, d = g0.copy(), d0.copy(); best = cost(g, d); r = 1.0
    for i in range(110):
        g2 = g + np.array([rng.gauss(0, .045 * r) for _ in 'xyz']); d2 = N(d + np.array([rng.gauss(0, .1 * r) for _ in 'xyz'])); c = cost(g2, d2)
        if c < best: best, g, d = c, g2, d2
        r = max(.2, r * .975)
    return {**k, 'grip': tuple(g), 'dir': tuple(d)}
memo = {}
_comfortable = comfortable
def comfortable(k):                                                          # shared poses must stay identical across clips
    key = repr([np.round(np.array(k[c], float), 4).tolist() for c in CH])
    if key not in memo: memo[key] = _comfortable(k)
    return memo[key]

def write(name, length, keys):
    act = bpy.data.actions.new(name); arm.animation_data_create(); arm.animation_data.action = act; n = round(length * FPS); rng.seed(7)
    stats, prev = [], {}
    if keys: keys = [(t, comfortable(k)) for t, k in keys]
    raw = [pose(sample(keys, min(f / FPS, length)) if keys else idle(f / FPS % length), f / FPS) for f in range(n + 1)]
    for D, J, gp, d in raw:                                                  # draw the hands in wherever one cannot reach
        for _ in range(30):
            o = [min(x[8] for x in arm_options(s_, D, J, g_, d, SWIVELS[::4])) for s_, g_ in (('R', gp), ('L', gp - d * SPACING))]
            if max(o) < .004: break
            gp += N(J['Spine'] + D['Spine'] @ v(0, .1, .12) - gp) * .015
    if keys:
        dg, dd = np.zeros((len(raw), 3)), np.zeros((len(raw), 3)); sw = SWIVELS[::4]
        def both(i, g_, d_): return sum(min(o[0] for o in arm_options(q, raw[i][0], raw[i][1], g_ - d_ * (SPACING if q == 'L' else 0), d_, sw)) for q in 'RL')
        for i, (D, J, gp, d) in enumerate(raw):
            c0 = both(i, gp, d)
            if c0 < 8: continue
            r_ = random.Random(5); b_ = c0
            for _ in range(60):
                x, y = np.array([r_.gauss(0, .05) for _ in 'xyz']), np.array([r_.gauss(0, .09) for _ in 'xyz']); c = both(i, gp + x, N(d + y)) + (np.linalg.norm(x) / .06) ** 2 + (np.linalg.norm(y) / .16) ** 2
                if c < b_: b_, dg[i], dd[i] = c, x, y
        k_ = np.hanning(11)[1:-1]; k_ /= k_.sum()
        for a_ in (dg, dd):
            for c in range(3): a_[:, c] = np.convolve(np.pad(a_[:, c], len(k_) // 2, mode='edge'), k_, 'valid')
        dg[0] = dg[-1] = dd[0] = dd[-1] = 0
        raw = [(D, J, gp + dg[i], N(d + dd[i])) for i, (D, J, gp, d) in enumerate(raw)]
    G_ = np.array([r[2] for r in raw]); ends = G_[[0, -1]].copy(); G_ = np.stack([np.convolve(np.pad(G_[:, c], 3, mode='edge'), np.array([1, 2, 3, 4, 3, 2, 1]) / 16, 'valid') for c in range(3)], 1); G_[[0, -1]] = ends
    frames = [[D, J, G_[f], d] for f, (D, J, _, d) in enumerate(raw)]; sol = {}
    for s_ in 'RL':
        pts = [(f[2] if s_ == 'R' else f[2] - f[3] * SPACING) for f in frames]
        ang = smooth_path([arm_options(s_, f[0], f[1], p_, f[3]) for f, p_ in zip(frames, pts)], not keys)
        ang = soften(ang, not keys, lambda i, a: arm_options(s_, frames[i][0], frames[i][1], pts[i], frames[i][3], [a])[0][0])
        sol[s_] = [arm_options(s_, f[0], f[1], p_, f[3], [a])[0] for f, p_, a in zip(frames, pts, ang)]
        for f, o in zip(frames, sol[s_]): put_arm(s_, f[0], o)
    frames = [(f[0], f[1], (f[2], f[3], sol['R'][i][8:] + sol['R'][i][6:8], sol['L'][i][8:] + sol['L'][i][6:8])) for i, f in enumerate(frames)]
    for f, (D, J, info) in enumerate(frames):
        bpy.context.scene.frame_set(f)
        heads = {'Hips': J['Hips']}
        for b in arm.data.bones:                                            # parents come first
            if b.name not in D and b.parent: D[b.name] = D[b.parent.name]
            Dm = C.T @ D[b.name] @ C
            if b.parent: heads[b.name] = heads[b.parent.name] + D[b.parent.name] @ (P[b.name] - P[b.parent.name])
            pb = arm.pose.bones[b.name]; pb.rotation_mode = 'QUATERNION'
            rest = (MW @ b.matrix_local).to_quaternion(); world = Matrix(Dm.tolist()).to_quaternion() @ rest
            M = Matrix.LocRotScale(Vector(C.T @ heads[b.name]), world, (MW @ b.matrix_local).to_scale())
            local = MW.inverted() @ M
            parent = getattr(write, 'm', {}).get(b.parent.name) if b.parent else None
            basis = (b.matrix_local.inverted() @ local) if not b.parent else ((b.parent.matrix_local.inverted() @ b.matrix_local).inverted() @ (parent.inverted() @ local))
            write.m = getattr(write, 'm', {}); write.m[b.name] = local
            q = basis.to_quaternion()
            if b.name in prev and q.dot(prev[b.name]) < 0: q.negate()
            prev[b.name] = q; pb.rotation_quaternion = q; pb.keyframe_insert('rotation_quaternion', frame=f)
            if b.name == 'Hips': pb.location = basis.to_translation(); pb.keyframe_insert('location', frame=f)
        gp, d, R, L = info; stats.append((R[0], L[0], R[1], L[1], abs(R[2] - 50), abs(L[2] - 50)))
    print('RESULT   bend by frame R', ' '.join('%d' % x[2] for x in stats), '\nRESULT                  L', ' '.join('%d' % x[3] for x in stats)) if keys else None
    s = np.array(stats); track = arm.animation_data.nla_tracks.new(); track.name = name
    print('RESULT %-8s %2d frames | palm miss cm R %.1f L %.1f | wrist bend R %d L %d | roll off mid R %d L %d' % (name, n, *(s[:, :2].max(0) * 100), *s[:, 2:].max(0)))
    tip = np.array([f[2][0] + f[2][1] * REACH_TIP for f in frames]); sp = np.linalg.norm(np.diff(tip, axis=0), axis=1) * FPS
    print('RESULT   tip speed m/s', ' '.join('%d' % x for x in sp), '| lowest tip %.2f' % tip[:, 1].min())
    arm.animation_data.action = None
    st = track.strips.new(name, 0, act); st.name = name
for name, (length, keys) in CLIPS.items(): write(name, length, keyed(keys) if keys else None)
bpy.context.scene.render.fps = FPS
if BLEND:                                                                    # a file to look at: her, the sword in hand, one swing per action
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=os.path.join(os.path.dirname(SRC), 'ps2_oathless_symbiote_blade.glb'))
    new = [o for o in bpy.data.objects if o not in before]; pts = [np.array(o.matrix_world @ Vector(c)) for o in new if o.type == 'MESH' for c in o.bound_box]
    lo, hi = np.min(pts, 0), np.max(pts, 0); k = 2.2 / 1.01714 / (hi[2] - lo[2]); e = bpy.data.objects.new('Greatsword', None); bpy.context.collection.objects.link(e)
    for o in new:
        if o.parent is None: o.matrix_world = Matrix.Translation(-Vector(((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2] + .42 / 2.2 * (hi[2] - lo[2])))) @ o.matrix_world; o.parent = e
    c, sh = grip['R']; at = C.T @ (P['RightHand'] + c); R_ = Vector((0, 0, 1)).rotation_difference(Vector(C.T @ sh))
    for t in list(arm.animation_data.nla_tracks): t.mute = True
    arm.animation_data.action = None
    for pb in arm.pose.bones: pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
    bpy.context.view_layer.update(); e.parent = arm; e.parent_type = 'BONE'; e.parent_bone = 'RightHand'; bpy.context.view_layer.update()
    e.matrix_world = Matrix.LocRotScale(Vector(at), R_, Vector((k, k, k))); arm.animation_data.action = bpy.data.actions['GS_Cut']
    try: arm.animation_data.action_slot = bpy.data.actions['GS_Cut'].slots[0]
    except Exception: pass
    bpy.context.scene.frame_end = 78; bpy.ops.wm.save_as_mainfile(filepath=BLEND)
    arm.animation_data.action = None
    for t in arm.animation_data.nla_tracks: t.mute = False
    for o in new + [e]:
        if o.name in bpy.data.objects: bpy.data.objects.remove(o)
for o in list(bpy.data.objects):
    if o.type == 'MESH': bpy.data.objects.remove(o)                          # clips only: the game has her body
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_optimize_animation_size=False, export_skins=False)
