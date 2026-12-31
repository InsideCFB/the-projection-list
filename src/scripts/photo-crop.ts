/** Same choose, drag, zoom, and square crop used when adding a list photo. */
export function bindPhotoCrop(photoForm: HTMLFormElement): void {
  const input = photoForm.querySelector('[data-photo-input]');
  const crop = photoForm.querySelector('[data-photo-crop]');
  const frame = photoForm.querySelector('[data-photo-frame]');
  const preview = photoForm.querySelector('[data-photo-preview]');
  const zoomInput = photoForm.querySelector('[data-photo-zoom]');
  if (
    !(input instanceof HTMLInputElement) ||
    !(crop instanceof HTMLElement) ||
    !(frame instanceof HTMLElement) ||
    !(preview instanceof HTMLImageElement) ||
    !(zoomInput instanceof HTMLInputElement)
  ) {
    return;
  }

  const source = new Image();
  let zoom = 1;
  let offsetX = 0;
  let offsetY = 0;
  let ready = false;
  let dragging = false;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let objectUrl = '';
  let applyingCrop = false;

  const frameSize = () => frame.clientWidth;
  const coverScale = () => {
    const size = frameSize();
    return Math.max(size / source.naturalWidth, size / source.naturalHeight);
  };
  const clampOffsets = () => {
    const size = frameSize();
    const scale = coverScale() * zoom;
    offsetX = Math.min(0, Math.max(size - source.naturalWidth * scale, offsetX));
    offsetY = Math.min(0, Math.max(size - source.naturalHeight * scale, offsetY));
  };
  const paint = () => {
    const scale = coverScale() * zoom;
    preview.style.width = `${source.naturalWidth * scale}px`;
    preview.style.height = `${source.naturalHeight * scale}px`;
    preview.style.transform = `translate(${offsetX}px, ${offsetY}px)`;
  };
  const centerImage = () => {
    const size = frameSize();
    const scale = coverScale() * zoom;
    offsetX = (size - source.naturalWidth * scale) / 2;
    offsetY = (size - source.naturalHeight * scale) / 2;
    clampOffsets();
    paint();
  };

  input.addEventListener('change', () => {
    if (applyingCrop) return;
    const file = input.files?.[0];
    ready = false;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    if (!file) {
      crop.hidden = true;
      return;
    }
    objectUrl = URL.createObjectURL(file);
    source.onload = () => {
      preview.src = objectUrl;
      zoom = 1;
      zoomInput.value = '1';
      crop.hidden = false;
      ready = true;
      centerImage();
    };
    source.onerror = () => {
      crop.hidden = true;
      ready = false;
    };
    source.src = objectUrl;
  });

  zoomInput.addEventListener('input', () => {
    if (!ready) return;
    const next = Number(zoomInput.value);
    const size = frameSize();
    const oldScale = coverScale() * zoom;
    const newScale = coverScale() * next;
    const center = size / 2;
    const imageX = (center - offsetX) / oldScale;
    const imageY = (center - offsetY) / oldScale;
    zoom = next;
    offsetX = center - imageX * newScale;
    offsetY = center - imageY * newScale;
    clampOffsets();
    paint();
  });

  frame.addEventListener('pointerdown', (event) => {
    if (!ready) return;
    dragging = true;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    frame.setPointerCapture(event.pointerId);
  });
  frame.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    offsetX += event.clientX - lastPointerX;
    offsetY += event.clientY - lastPointerY;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    clampOffsets();
    paint();
  });
  const stopDrag = () => {
    dragging = false;
  };
  frame.addEventListener('pointerup', stopDrag);
  frame.addEventListener('pointercancel', stopDrag);

  photoForm.addEventListener('submit', (event) => {
    if (!ready) return;
    event.preventDefault();
    const output = 640;
    const canvas = document.createElement('canvas');
    canvas.width = output;
    canvas.height = output;
    const context = canvas.getContext('2d');
    if (!context) {
      photoForm.submit();
      return;
    }
    const size = frameSize();
    const scale = coverScale() * zoom;
    context.drawImage(source, -offsetX / scale, -offsetY / scale, size / scale, size / scale, 0, 0, output, output);
    canvas.toBlob((blob) => {
      if (!blob) {
        photoForm.submit();
        return;
      }
      const cropped = new File([blob], 'photo.jpg', { type: 'image/jpeg' });
      const data = new DataTransfer();
      data.items.add(cropped);
      applyingCrop = true;
      input.files = data.files;
      photoForm.submit();
    }, 'image/jpeg', 0.92);
  });
}
