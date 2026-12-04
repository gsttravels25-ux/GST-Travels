/** Apply browser image orientation and prepare readable, compact document pages. */
export async function prepareDocumentImage(file:File){
 const image=await createImageBitmap(file,{imageOrientation:'from-image'});
 try{
  if(!image.width||!image.height||image.width*image.height>40000000)throw Error('Image dimensions are too large.');
  const scale=Math.min(1,2400/Math.max(image.width,image.height));
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
  const context=canvas.getContext('2d');if(!context)throw Error('Image preparation is unavailable.');
  context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);
  const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(Error('The image could not be prepared.')),'image/jpeg',0.88));
  return {bytes:new Uint8Array(await blob.arrayBuffer()),mime:'image/jpeg'};
 }finally{image.close()}
}
