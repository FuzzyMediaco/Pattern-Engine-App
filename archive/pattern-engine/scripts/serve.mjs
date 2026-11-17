import http from 'node:http';
import worker from '../dist/worker.mjs';
const port=Number(process.env.PORT)||8743;
http.createServer(async(req,res)=>{
 try{
  const chunks=[];let bytes=0;
  for await(const chunk of req){bytes+=chunk.length;if(bytes>98304){res.writeHead(413);res.end('Request too large');return;}chunks.push(chunk);}
  const response=await worker.fetch(new Request('http://'+req.headers.host+req.url,{method:req.method,headers:req.headers,...(chunks.length?{body:Buffer.concat(chunks)}:{})}));
  res.writeHead(response.status,Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
 }catch(err){res.writeHead(500);res.end('Request interrupted');console.error(err.message);}
}).listen(port,'0.0.0.0',()=>console.log(`Pattern Engine ready on http://localhost:${port}`));
