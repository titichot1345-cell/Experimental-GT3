// Positions in metres relative to the car: +Z behind, -Z ahead.
export const cameraModes=Object.freeze([
  {label:'ไล่ตาม',eye:[0,2.45,6.9],look:[0,.75,-5.8],fov:57},
  {label:'ไล่ตามระยะไกล',eye:[0,4.2,10.3],look:[0,.5,-6.5],fov:56},
  {label:'ฝากระโปรง',eye:[0,1.45,-.7],look:[0,1.05,-25],fov:72},
  {label:'กันชนหน้า',eye:[0,.73,-2.85],look:[0,.85,-25],fov:76},
  {label:'มุมด้านข้าง',eye:[4.8,2.2,4.5],look:[0,.65,-4.8],fov:62}
]);
