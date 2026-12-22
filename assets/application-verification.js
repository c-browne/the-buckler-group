/* Turnstile runs only when a valid application is submitted, not while it is read. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.TBGApplicationVerification=factory();
})(typeof self!=='undefined'?self:this,function(){
  'use strict';
  function verificationError(message){var error=new Error(message);error.name='TBGVerificationError';return error;}
  function create(options){
    var win=options.window,doc=options.document,widget=options.widget,status=options.status,retry=options.retry;
    var ready=false,widgetId=null,pending=null,generation=0;
    function notify(){if(options.onStateChange)options.onStateChange();}
    function message(text){status.textContent=text;}
    function resetWidget(){if(widgetId!==null&&win.turnstile){try{win.turnstile.reset(widgetId);}catch{}}}
    function challengeFailure(text){
      if(pending){finish(verificationError(text));return;}
      generation++;ready=false;message(text);retry.hidden=false;notify();
    }
    function finish(error,token){
      if(!pending)return;
      var current=pending;pending=null;win.clearTimeout(current.timer);
      if(error){resetWidget();message(error.message);retry.hidden=false;current.reject(error);}
      else{message('Security verification complete.');retry.hidden=true;current.resolve(token);}
      notify();
    }
    function loadScript(){
      if(win.turnstile)return Promise.resolve();
      return new Promise(function(resolve,reject){
        var script=doc.createElement('script');
        script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async=true;script.defer=true;
        script.onload=function(){resolve();};
        script.onerror=function(){reject(verificationError('Security verification could not load. Please allow the security check and retry.'));};
        doc.head.appendChild(script);
      });
    }
    function initialize(){
      var run=++generation,timer;
      ready=false;retry.hidden=true;message('Preparing security verification…');notify();
      if(widgetId!==null&&win.turnstile){try{win.turnstile.remove(widgetId);}catch{}widgetId=null;}
      var work=Promise.resolve().then(function(){return win.fetch('/.netlify/functions/application-config',{cache:'no-store',credentials:'same-origin'});})
        .then(function(response){if(!response.ok)throw verificationError('Security verification is temporarily unavailable. Please retry.');return response.json();})
        .then(function(config){
          if(run!==generation)throw verificationError('Security check was restarted.');
          if(typeof config.siteKey!=='string'||!config.siteKey||config.action!=='strategic_session_application')throw verificationError('Security verification is temporarily unavailable. Please retry.');
          return loadScript().then(function(){return config;});
        }).then(function(config){
          if(run!==generation)return;
          widgetId=win.turnstile.render(widget,{
            sitekey:config.siteKey,action:config.action,theme:'dark',execution:'execute',appearance:'interaction-only',
            size:widget.clientWidth>0&&widget.clientWidth<300?'compact':'flexible',
            retry:'never','refresh-expired':'manual',
            callback:function(token){if(run===generation)finish(null,token);},
            'error-callback':function(){if(run===generation)challengeFailure('Security verification was interrupted. Please retry the security check.');return true;},
            'expired-callback':function(){if(run===generation)message('The security check expired. Select Submit application to verify again.');},
            'timeout-callback':function(){if(run===generation)challengeFailure('The security check timed out. Please retry.');}
          });
          if(run!==generation)return;
          ready=true;message('Security verification will run when you submit.');notify();
        });
      var timeout=new Promise(function(resolve,reject){timer=win.setTimeout(function(){reject(verificationError('Security verification could not load. Please retry, or contact TBG if it remains unavailable.'));},15000);});
      return Promise.race([work,timeout]).catch(function(error){
        if(run!==generation)return;
        generation++;ready=false;message(error.name==='TBGVerificationError'?error.message:'Security verification could not load. Please retry.');retry.hidden=false;notify();
      }).finally(function(){win.clearTimeout(timer);});
    }
    var controller={
      get ready(){return ready;},
      verify:function(){
        if(!ready)return Promise.reject(verificationError('Security verification is still loading. Please wait or retry the security check.'));
        if(pending)return pending.promise;
        var resolve,reject,promise=new Promise(function(yes,no){resolve=yes;reject=no;});
        pending={promise:promise,resolve:resolve,reject:reject,timer:win.setTimeout(function(){finish(verificationError('The security check timed out. Please retry.'));},240000)};
        message('Completing security verification…');retry.hidden=true;notify();
        resetWidget();
        try{win.turnstile.execute(widgetId);}catch{finish(verificationError('Security verification could not start. Please retry.'));}
        return promise;
      },
      reset:function(){
        if(pending)finish(verificationError('The security check was reset. Please submit again.'));
        resetWidget();if(ready)message('Security verification will run when you submit.');
      },
      initialize:initialize
    };
    retry.addEventListener('click',function(){if(ready){controller.reset();retry.hidden=true;}else{controller.loading=initialize();}});
    controller.loading=initialize();
    return controller;
  }
  return {create:create};
});
