Java.perform(function() {
    var Toast = Java.use("android.widget.Toast");
    Toast.makeText.overload('android.content.Context', 'java.lang.CharSequence', 'int').implementation = function(ctx, text, duration) {
        console.log("[TOAST] " + text);
        return this.makeText(ctx, text, duration);
    };
});