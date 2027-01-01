/**
 * The published OpenCV.js builds functions from strings at run time, which the
 * site's Content-Security-Policy blocks. These replacements do the same work
 * with ordinary closures. Every edit must match exactly once, so an OpenCV
 * update that changes this code fails the build instead of breaking the app.
 */
function replaceBetween(source, start, end, replacement) {
  const from = source.indexOf(start)
  if (from < 0) throw new Error(`OpenCV patch: start not found: ${start}`)
  if (source.indexOf(start, from + 1) >= 0) throw new Error(`OpenCV patch: start is not unique: ${start}`)
  const to = source.indexOf(end, from + start.length)
  if (to < 0) throw new Error(`OpenCV patch: end not found: ${end}`)
  return source.slice(0, from) + replacement + source.slice(to + end.length)
}

const WASM_PREFIX = 'var wasmBinaryFile="data:application/octet-stream;base64,'

/** Returns an ES module whose default export takes the WASM bytes and resolves to `{ cv }`. */
export function patchOpenCv(original) {
  const wasmFrom = original.indexOf(WASM_PREFIX)
  if (wasmFrom < 0) throw new Error('OpenCV patch: embedded WASM not found')
  const base64From = wasmFrom + WASM_PREFIX.length
  const base64To = original.indexOf('"', base64From)
  const wasm = Buffer.from(original.slice(base64From, base64To), 'base64')
  if (wasm.subarray(0, 4).toString('latin1') !== '\0asm') throw new Error('OpenCV patch: invalid WASM')

  let code = original.slice(0, wasmFrom) + 'var wasmBinaryFile="opencv.wasm' + original.slice(base64To)

  code = replaceBetween(
    code,
    'return new Function("body",',
    '(body)}',
    'return function(){"use strict";return body.apply(this,arguments)}}',
  )

  code = replaceBetween(
    code,
    'function makeDynCaller(dynCall){',
    'return new Function("dynCall","rawFunction",body)(dynCall,rawFunction)}',
    'function makeDynCaller(dynCall){var count=signature.length-1;return function(){' +
      'var args=[rawFunction];for(var i=0;i<count;++i){args.push(arguments[i])}' +
      'return dynCall.apply(null,args)}}',
  )

  code = replaceBetween(
    code,
    'var returns=argTypes[0].name!=="void";var argsList="";',
    'var invokerFunction=new_(Function,args1).apply(null,args2);return invokerFunction}',
    'var returns=argTypes[0].name!=="void";return function(){' +
      'if(arguments.length!==argCount-2){throwBindingError("function "+humanName+" called with "+arguments.length+" arguments, expected "+(argCount-2)+" args!")}' +
      'var destructors=needsDestructorStack?[]:null;var first=isClassMethodFunc?2:1;var wired=[cppTargetFunc];' +
      'if(isClassMethodFunc){wired.push(argTypes[1].toWireType(destructors,this))}' +
      'for(var i=0;i<argCount-2;++i){wired.push(argTypes[i+2].toWireType(destructors,arguments[i]))}' +
      'var rv=cppInvokerFunc.apply(null,wired);' +
      'if(needsDestructorStack){runDestructors(destructors)}else{' +
      'for(var i=isClassMethodFunc?1:2;i<argTypes.length;++i){var destroy=argTypes[i].destructorFunction;' +
      'if(destroy!==null){destroy(wired[i===1?1:first+i-2])}}}' +
      'if(returns){return argTypes[0].fromWireType(rv)}}}',
  )

  code = replaceBetween(
    code,
    'var params=["retType"];var args=[retType];',
    'var invokerFunction=new_(Function,params).apply(null,args);',
    'var invokerFunction=function(handle,name,destructors,args){var values=[];var offset=0;' +
      'for(var i=1;i<argCount;++i){values.push(types[i].readValueFromPointer(args+offset));offset+=types[i]["argPackAdvance"]}' +
      'var rv=handle[name].apply(handle,values);' +
      'for(var i=1;i<argCount;++i){if(types[i]["deleteObject"]){types[i].deleteObject(values[i-1])}}' +
      'if(!retType.isVoid){return retType.toWireType(destructors,rv)}};',
  )

  code = replaceBetween(code, "if (typeof Module === 'undefined')", 'return cv(Module);', 'return cv(options);')

  if (/new Function\(|new_\(Function/.test(code)) throw new Error('OpenCV patch: generated code remains')

  const module =
    'export default function loadOpenCv(wasmBinary) {\n' +
    '  return new Promise((resolve, reject) => {\n' +
    '    const module = { exports: {} };\n' +
    // Wrapped in an object: some OpenCV builds have a `then` method, which would confuse `await`.
    '    const options = { wasmBinary, onAbort: reject, onRuntimeInitialized: () => resolve({ cv: options }) };\n' +
    code +
    '\n  });\n}\n'
  return { module, wasm }
}
