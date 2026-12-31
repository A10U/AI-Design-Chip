// Silica · two-feature binary classifier, domain [-2, 2] per feature
const model = {
  "inputScale": 128,
  "weightScale": 16,
  "scale": 32768,
  "weights": [
    [
      {
        "w": [
          43,
          40
        ],
        "bias": 2259
      },
      {
        "w": [
          -56,
          14
        ],
        "bias": -4113
      },
      {
        "w": [
          64,
          -2
        ],
        "bias": -4514
      }
    ],
    [
      {
        "w": [
          -34,
          -42,
          54
        ],
        "bias": 77934
      }
    ]
  ]
};
function logit(net, x, y) {
    let a = [Math.round(x * net.inputScale), Math.round(y * net.inputScale)];
    for (let l = 0; l < net.weights.length; l++) {
      const b = [];
      for (const { w, bias } of net.weights[l]) {
        let value = bias;
        for (let i = 0; i < w.length; i++) value += w[i] * a[i];
        b.push(l === net.weights.length - 1 ? value : Math.max(0, value));
      }
      a = b;
    }
    return a[0];
  }
function predict(x,y){
  if (![x,y].every(n=>Number.isFinite(n)&&Math.abs(n)<=2)) throw Error('Expected two numbers in [-2, 2]');
  const score = logit(model,x,y)/model.scale;
  return {label:Number(score>=0), score, probability:1/(1+Math.exp(-score))};
}
if(typeof module!=='undefined') module.exports={model,predict};
