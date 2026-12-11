import { AlertCircle, File as FileIcon, UploadCloud, X } from 'lucide-react';
import * as React from 'react';

import { useTranslation } from '@/hooks/useTranslation';
import {
  getUploadValidationMessage,
  UPLOAD_POLICIES,
  type UploadPolicyKey,
  validateUploadFile,
} from '@/lib/uploadValidation';
import { cn } from '@/lib/utils';

import { Button } from './button';

export interface FileUploadProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'onDrop'> {
  onFileSelect: (file: File | null) => void;
  selectedFile?: File | null;
  policy?: UploadPolicyKey;
  accept?: string;
  maxSize?: number; // em bytes
  disabled?: boolean;
}

const POLICY_HINT_KEY = {
  attachment: 'upload.attachmentHint',
  profilePicture: 'upload.profilePictureHint',
  shoppingCsv: 'upload.shoppingCsvHint',
} as const;

export function FileUpload({
  onFileSelect,
  selectedFile,
  policy,
  accept,
  maxSize,
  disabled,
  className,
  ...props
}: FileUploadProps) {
  const { t } = useTranslation();
  const [isDragActive, setIsDragActive] = React.useState(false);
  const [validationError, setValidationError] = React.useState<string | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const policyConfig = policy ? UPLOAD_POLICIES[policy] : undefined;
  const effectiveAccept = accept ?? policyConfig?.accept;
  const effectiveMaxSize = maxSize ?? policyConfig?.maxBytes;

  React.useEffect(() => {
    if (!selectedFile && inputRef.current) {
      inputRef.current.value = '';
    }
  }, [selectedFile]);

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled) setIsDragActive(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);

    if (disabled) return;

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  const handleFile = (file: File) => {
    if (policy) {
      const check = validateUploadFile(file, policy);
      if (!check.ok) {
        setValidationError(getUploadValidationMessage(check.code));
        onFileSelect(null);
        if (inputRef.current) inputRef.current.value = '';
        return;
      }
    } else {
      if (file.size <= 0) {
        setValidationError(getUploadValidationMessage('File_FileEmpty'));
        onFileSelect(null);
        if (inputRef.current) inputRef.current.value = '';
        return;
      }
      if (effectiveMaxSize && file.size > effectiveMaxSize) {
        setValidationError(getUploadValidationMessage('File_TooLarge'));
        onFileSelect(null);
        if (inputRef.current) inputRef.current.value = '';
        return;
      }
    }
    setValidationError(null);
    onFileSelect(file);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFile(e.target.files[0]);
    }
  };

  const handleRemove = (e: React.MouseEvent) => {
    e.stopPropagation();
    setValidationError(null);
    onFileSelect(null);
    if (inputRef.current) {
      inputRef.current.value = '';
    }
  };

  const hintText = policy ? t(POLICY_HINT_KEY[policy]) : t('upload.selectFileHint');

  return (
    <div className="space-y-2 w-full">
      <div
        className={cn(
          'relative group flex flex-col items-center justify-center w-full rounded-2xl border-2 border-dashed transition-all duration-200 cursor-pointer',
          validationError
            ? 'border-destructive/60 bg-destructive/5'
            : isDragActive
              ? 'border-primary bg-primary/5'
              : 'border-border/60 bg-muted/30 hover:bg-muted/50 hover:border-border',
          disabled && 'opacity-50 cursor-not-allowed hover:bg-muted/30 hover:border-border/60',
          className
        )}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => !disabled && inputRef.current?.click()}
        {...props}
      >
        <input
          ref={inputRef}
          type="file"
          accept={effectiveAccept}
          className="hidden"
          onChange={handleChange}
          disabled={disabled}
        />

        <div className="flex flex-col items-center justify-center p-6 text-center w-full">
          {selectedFile ? (
            <div className="flex flex-col items-center gap-3 w-full">
              <div className="flex items-center justify-center w-12 h-12 rounded-full bg-primary/10 text-primary">
                <FileIcon className="w-6 h-6" />
              </div>
              <div className="flex flex-col items-center gap-1 overflow-hidden w-full px-4">
                <span className="text-sm font-medium truncate w-full text-center">
                  {selectedFile.name}
                </span>
                <span className="text-xs text-muted-foreground">
                  {(selectedFile.size / 1024 / 1024).toFixed(2)} MB
                </span>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="mt-2 h-8 text-xs rounded-xl"
                onClick={handleRemove}
                disabled={disabled}
              >
                <X className="w-3.5 h-3.5 mr-1" />
                {t('upload.removeFile')}
              </Button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3">
              <div className="flex items-center justify-center w-12 h-12 rounded-full bg-muted-foreground/10 text-muted-foreground group-hover:scale-110 transition-transform">
                <UploadCloud className="w-6 h-6" />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-sm font-semibold text-foreground">
                  {t('upload.clickOrDrag')}
                </span>
                <span className="text-xs text-muted-foreground">{hintText}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {validationError && (
        <p
          role="alert"
          className="flex items-center gap-1.5 text-xs font-medium text-destructive px-1"
        >
          <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{validationError}</span>
        </p>
      )}
    </div>
  );
}
