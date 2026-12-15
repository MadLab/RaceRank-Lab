import {TrueSkill} from "ts-trueskill";
import metadata from "ts-trueskill/package.json" with {type:"json"};

// Only the four one-dimensional truncation hooks differ from ts-trueskill.
const {version}=metadata;

// For an upset z standard deviations into the tail, the inverse Mills
// ratio is z+r. Laplace's continued fraction computes r directly, avoiding
// both division by an underflowed CDF and subtraction of nearly equal values.
function excess(z) {
  let r=0;
  for (let k=56;k>0;k--) r=k/(z+r);
  return r;
}

// Gauss–Legendre rule on [0,1]. Generate the nodes once from the positive
// roots of P32 and their reflections.
function quadrature() {
  const nodes=[];
  for (let i=1;i<=16;i++) {
    let x=Math.cos(Math.PI*(i-0.25)/32.5),derivative;
    for (let j=0;j<12;j++) {
      let a=1,b=x;
      for (let k=2;k<=32;k++) [a,b]=[b,((2*k-1)*x*b-(k-1)*a)/k];
      derivative=32*(x*b-a)/(x*x-1);
      if (Math.abs(b/derivative)<1e-16) break;
      x-=b/derivative;
    }
    const weight=1/((1-x*x)*derivative**2);
    nodes.push([(1-x)/2,weight],[(1+x)/2,weight]);
  }
  return nodes;
}
const nodes=quadrature();

// Reflect a far-tail draw interval so its closer endpoint a is positive.
// Integrate the first two moments of u = Z-a relative to the density at a.
// Stop once a*u + u²/2 reaches 48, beyond double precision for this ratio.
function draw(diff,margin) {
  const a=Math.abs(diff)-margin;
  const width=Math.min(2*margin,96/(Math.hypot(a,Math.sqrt(96))+a));
  let mass=0,first=0,second=0;
  for (const [x,weight] of nodes) {
    const u=x*width;
    const w=weight*Math.exp(-u*(a+u/2));
    mass+=w;
    first+=w*u;
    second+=w*u*u;
  }
  const mean=first/mass;
  return {v:-Math.sign(diff)*(a+mean),w:1-(second/mass-mean*mean)};
}

export class StableTrueSkill extends TrueSkill {
  _vWin(diff,margin) {
    const z=margin-diff;
    return z>=4 ? z+excess(z) : super._vWin(diff,margin);
  }
  _wWin(diff,margin) {
    const z=margin-diff;
    if (z>=4) {
      const r=excess(z);
      return (z+r)*r;
    }
    // For an overwhelming favorite the CDF rounds to one. The variance
    // correction tends to zero and a zero correction is a valid no-op.
    if (z < -37) return Math.exp(Math.log(-z)-z*z/2-Math.log(2*Math.PI)/2);
    return super._wWin(diff,margin);
  }
  _vDraw(diff,margin) {
    return Math.abs(diff)-margin>=4 ? draw(diff,margin).v : super._vDraw(diff,margin);
  }
  _wDraw(diff,margin) {
    return Math.abs(diff)-margin>=4 ? draw(diff,margin).w : super._wDraw(diff,margin);
  }
}

export const stableTrueSkill={
  id:"trueskill-stable",label:"TrueSkill with stable tail moments",
  version:"ts-trueskill "+version+" / moments 1",
  candidates:[{beta:25/6},{beta:3},{beta:6}],
  create({beta=25/6,qualifyingWeight=0}={}) {
    if (version!=="5.1.0") throw Error("Recheck the TrueSkill truncation hooks for this version");
    if (!(Number.isFinite(beta) && beta>0)) throw Error("Expected positive finite beta");
    const engine=new StableTrueSkill(25,25/3,beta);
    const states=new Map();
    const current=id=>states.get(id) ?? engine.createRating();
    return {
      rating:id=>current(id).mu,
      snapshot(field) {
        const prior=new Map(field.map(({id})=>[id,current(id)]));
        return {
          rating:id=>prior.get(id).mu,
          predicts(a,b) {
            const x=prior.get(a),y=prior.get(b);
            return x.mu===y.mu ? 0.5 : engine.winProbability([x],[y]);
          },
        };
      },
      observe(field,date,race) {
        if (qualifyingWeight && race?.qualifying) {
          const starters=new Set(field.map(r=>r.id));
          const order=race.qualifying.filter(([id])=>starters.has(id)).map(([id,place])=>({id,place}))
            .sort((a,b)=>a.place-b.place || a.id.localeCompare(b.id));
          if (order.length>=2) this.observe(order,date);
        }
        const next=engine.rate(field.map(({id})=>[current(id)]),field.map(r=>r.place));
        for (const [r] of next) {
          if (!Number.isFinite(r.mu) || !Number.isFinite(r.sigma) || r.sigma<=0)
            throw Error("Invalid TrueSkill posterior");
        }
        field.forEach(({id},i)=>states.set(id,next[i][0]));
      },
    };
  },
};
