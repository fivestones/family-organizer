/** What a browser says of itself besides its name for it. Only the page knows these; the server does not. */
export interface BrowserHints {
    /** An iPad's Safari gives the same name as a Mac's. Only a screen that is touched tells them apart. */
    touch?: boolean;
    /** Opened from the home screen, where the app has a window of its own. */
    installed?: boolean;
}

/** A device in words a parent would use, such as "Safari on an iPad", from the name its browser goes by. */
export function describeBrowser(userAgent: string | null | undefined, hints: BrowserHints = {}): string {
    const text = userAgent ?? '';
    const browser =
        /\bEdg(?:e|A|iOS)?\//.test(text) ? 'Edge'
        : /\bOPR\/|\bOPiOS\//.test(text) ? 'Opera'
        : /\bFirefox\/|\bFxiOS\//.test(text) ? 'Firefox'
        : /\bSamsungBrowser\//.test(text) ? 'Samsung Internet'
        : /\bCriOS\/|\bChrome\/|\bChromium\//.test(text) ? 'Chrome'
        : /\bSafari\//.test(text) || /\b(?:iPhone|iPad)\b/.test(text) ? 'Safari'
        : null;
    const machine =
        /\biPhone\b/.test(text) ? 'an iPhone'
        : /\biPad\b/.test(text) || (/\bMacintosh\b/.test(text) && hints.touch) ? 'an iPad'
        : /\bAndroid\b/.test(text) ? (/\bMobile\b/.test(text) ? 'an Android phone' : 'an Android tablet')
        : /\bMacintosh\b/.test(text) ? 'a Mac'
        : /\bWindows\b/.test(text) ? 'a Windows computer'
        : /\bCrOS\b/.test(text) ? 'a Chromebook'
        : /\bLinux\b/.test(text) ? 'a Linux computer'
        : null;
    const app = hints.installed ? 'Home screen app' : browser;
    if (app && machine) return `${app} on ${machine}`;
    return app ?? (machine ? `A browser on ${machine}` : 'A browser');
}
