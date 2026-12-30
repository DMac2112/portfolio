// The exact inverse of the renderer's projection (render/index.ts draw()): a screen pixel to the
// direction the world looks through it. Same camera matrix, lens = 1/tan(fov*PI/360), lens/aspect across.
export function pointThrough(x:number,y:number,width:number,height:number,yaw:number,pitch:number,fov:number) {
  if (!(width>0) || !(height>0)) return {yaw,pitch}
  const lens=1/Math.tan(fov*Math.PI/360)
  const a=(2*x/width-1)*(width/height)/lens, b=(1-2*y/height)/lens
  const sy=Math.sin(yaw),cy=Math.cos(yaw),sp=Math.sin(pitch),cp=Math.cos(pitch)
  // camera columns: right, up, and minus the forward direction
  const dx=cy*a+(-sy*sp)*b+sy*cp
  const dy=cp*b+sp
  const dz=sy*a+(cy*sp)*b-cy*cp
  return {yaw:Math.atan2(dx,-dz),pitch:Math.asin(Math.max(-1,Math.min(1,dy/Math.hypot(dx,dy,dz))))}
}
