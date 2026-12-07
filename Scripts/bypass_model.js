Java.perform(function() {
    var Build = Java.use("android.os.Build");
    
    // Substitui o modelo pelo que o APK espera
    Build.MANUFACTURER.value = "Xiaomi";
    Build.MODEL.value = "25053PC47G";
    
    console.log("[*] Build.MANUFACTURER = " + Build.MANUFACTURER.value);
    console.log("[*] Build.MODEL = " + Build.MODEL.value);
    console.log("[*] Bypass activo! Abre o AdminPanel agora.");
});