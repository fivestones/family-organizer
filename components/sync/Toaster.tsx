'use client';

import { Toast, ToastClose, ToastDescription, ToastProvider, ToastTitle, ToastViewport } from '@/components/ui/toast';
import { useToast } from '@/components/ui/use-toast';

/** The app's messages, drawn as they always were, with a name on the button that closes one. */
export function Toaster() {
    const { toasts } = useToast();
    return (
        <ToastProvider>
            {toasts.map(({ id, title, description, action, ...props }) => (
                <Toast key={id} {...props}>
                    <div className="grid gap-1">
                        {title && <ToastTitle>{title}</ToastTitle>}
                        {description && <ToastDescription>{description}</ToastDescription>}
                    </div>
                    {action}
                    <ToastClose aria-label="Close message" />
                </Toast>
            ))}
            <ToastViewport />
        </ToastProvider>
    );
}
