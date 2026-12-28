import test from "node:test";
import assert from "node:assert/strict";
import {advance,dynamics,spring} from "./glassSpring.ts";
import {normalize,original} from "../design/model.ts";

test("material and motion are independent across global and local overrides",()=>{
  for(const material of ["classic","apple","fluid","crystal","soft","experimental"]){
    for(const travel of ["classic","smooth","fluid","elastic","spring","morph","fade","static"]){
      const pane={glass:{enabled:true,material},light:{travel}};
      const d=normalize({...pane,areas:{6:pane}});
      assert.equal(d.glass.material,material);
      assert.equal(d.light.travel,travel);
      assert.equal(d.areas[6]?.glass.material,material);
      assert.equal(d.areas[6]?.light.travel,travel);
    }
  }
});
test("rapid retargets converge at different refresh rates without accumulating motion",()=>{
  for(const hz of [30,60,144]){
    for(const travel of ["classic","smooth","fluid","elastic","spring","morph"]){
      const d=dynamics({...original.light,travel},1);
      const axis=spring(4);
      for(const to of [45,97,131,84,12,54,23,10,89,201]){
        advance(axis,to,d.clock/hz,d.decay,d.frequency);
        assert.ok(Number.isFinite(axis.value)&&axis.value>=0&&axis.value<=225);
      }
      for(let i=0;i<2*hz;i++)advance(axis,46,d.clock/hz,d.decay,d.frequency);
      assert.deepEqual(axis,spring(46));
    }
  }
});
test("motion limits are stable even on the first frame after a pause",()=>{
 const d=dynamics({...original.light,pace:200,ease:0,inertia:0,duration:80,elasticity:100,damping:0},1.5);
 const axis=spring(0);
 advance(axis,100,.16*d.clock,d.decay,d.frequency);
 assert.ok(Math.abs(axis.value-100)<.01);
});
