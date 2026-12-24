import { clamp } from './course.js';

// Relative tyre friction and rolling resistance multipliers. These are
// representative dry values, not measured compounds or laser-scan data.
export const surfaces = Object.freeze({
  road:{ grip:1, rolling:1, roughness:.0013 },
  kerb:{ grip:.86, rolling:1.4, roughness:.004 },
  grass:{ grip:.43, rolling:4.5, roughness:.007 },
  gravel:{ grip:.53, rolling:7.5, roughness:.010 }
});

// Sample each actual contact patch, independently of camera and frame rate.
export function roadContact(course, state, driver) {
  const center=course.at(driver.distance,driver.offset);
  const sh=Math.sin(center.heading),ch=Math.cos(center.heading);
  const grade=Math.tan(center.pitch),bank=Math.tan(center.roll);
  const gx=sh*grade+ch*bank, gz=-ch*grade+sh*bank;
  const ground=(x,z,ref)=>course.ground?.(x,z,ref)??ref;
  const h=ground(state.x,state.z,center.y);
  // Use the fitted route plane for slopes, avoiding height jumps at mesh
  // boundaries, and ground triangles for local contact displacement.
  const sn=Math.sin(state.heading),cs=Math.cos(state.heading);
  const wheels=state.wheels.map(w=>{
    const dx=sn*w.longitudinal+cs*w.lateral,dz=-cs*w.longitudinal+sn*w.lateral;
    const x=state.x+dx,z=state.z+dz,ref=h+dx*gx+dz*gz;
    const kind=course.ground?.(x,z)??(Math.abs(driver.offset)<center.width?'road':'grass');
    const material=surfaces[kind]??surfaces.road;
    const rough=material.roughness*(.55*Math.sin(x*3.7+z*2.2)+.45*Math.sin(x*8.3-z*5.1));
    const height=clamp(ground(x,z,ref)-ref,-.065,.065)+rough;
    return {kind, height, grip:material.grip, rolling:material.rolling};
  });
  return {gx,gz,wheels};
}
