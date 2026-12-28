import {order} from "@shared/taste";
self.onmessage=({data})=>self.postMessage({id:data.id,order:order(data.pool,data.recent,data.context)});