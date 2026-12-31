// Silica · two-feature binary classifier, domain [-2, 2] per feature
const model = {
  "inputScale": 128,
  "weightScale": 16,
  "scale": 32768,
  "weights": [
    [
      {
        "w": [
          -64,
          -43
        ],
        "bias": -1229
      },
      {
        "w": [
          -55,
          36
        ],
        "bias": 61
      },
      {
        "w": [
          -34,
          46
        ],
        "bias": -8192
      },
      {
        "w": [
          44,
          -63
        ],
        "bias": -676
      },
      {
        "w": [
          13,
          39
        ],
        "bias": -8192
      },
      {
        "w": [
          36,
          61
        ],
        "bias": -860
      },
      {
        "w": [
          -55,
          37
        ],
        "bias": -492
      },
      {
        "w": [
          -64,
          -40
        ],
        "bias": 246
      }
    ],
    [
      {
        "w": [
          -45,
          50,
          40,
          63,
          -34,
          -50,
          39,
          -27
        ],
        "bias": -53084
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
