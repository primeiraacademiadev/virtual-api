/** Public Arena authoring contract. No engine implementation or runtime dependency. */
export type Json=null|boolean|number|string|Json[]|{[key:string]:Json};
export type JsonObject=Record<string,Json>;
export type Filter=JsonObject;
export type HookSelectors=Partial<Record<'headers'|'path'|'params'|'query'|'body',Filter>>;
export type HookAction=
 | {type:'ERROR'|'RESPONSE';status:number;headers?:Record<string,string>;body?:Json}
 | {type:'DELAY';delayMs:number}
 | {type:'DROP'}
 | {type:'INTERCEPT';timeoutMs?:number};
export interface StartupHook {
 phase:'BEFORE'|'AFTER';
 virtualHost?:'default';
 operationId?:string;
 selectors?:HookSelectors;
 priority?:number;
 remainingMatches?:number;
 action:HookAction;
}
export interface ArenaManifest {
 name:string;
 version:string;
 openapi:string;
 database?:string;
 persistence?:{schemaVersion:number;collections:string[];validator?:string};
 bindings?:Record<string,string>;
 hooks?:StartupHook[];
}
export interface HandlerRequest {
 method:string;
 path:string;
 rawPath:string;
 params:Record<string,string>;
 query:Record<string,string|string[]>;
 headers:Record<string,string|string[]|undefined>;
 body?:Json;
}
export type OperationDefinition=JsonObject;
export interface DatabaseInfo {
 bytes:number;
 maxBytes:number;
 collections:{name:string;count:number}[];
}
export interface Collection {
 find(filter?:Filter):JsonObject[];
 findOne(filter?:Filter):JsonObject|null;
 count(filter?:Filter):number;
 insert(row:JsonObject):JsonObject;
 update(filter:Filter,patch:JsonObject):number;
 delete(filter:Filter):number;
}
export interface ArenaDatabase {
 names():string[];
 info():DatabaseInfo;
 reset():void;
 collection(name:string):Collection;
}
export interface HandlerClient {virtualClient:string|null;testUuid:string|null}
export type HandlerLogger=(event:string,details?:JsonObject)=>void;
export interface HandlerContext {
 request:HandlerRequest;
 database:ArenaDatabase;
 operation:OperationDefinition;
 client:HandlerClient;
 virtualHost:string;
 transactionId:string;
 operationId:string;
 signal:AbortSignal;
 logger:HandlerLogger;
}
export interface HandlerResponse {
 status:number;
 headers?:Record<string,string>;
 body?:Json;
}
export type Handler=(context:HandlerContext)=>HandlerResponse|Promise<HandlerResponse>;
/** Preserve contextual typing when defining a default exported handler. */
export function defineHandler(handler:Handler):Handler{return handler}
/** Preserve contextual typing when defining a manifest in TypeScript. Serialize it to manifest.json. */
export function defineArena(manifest:ArenaManifest):ArenaManifest{return manifest}
