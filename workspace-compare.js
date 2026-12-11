(() => {
  const form = document.getElementById('workspace-selector');
  const result = document.getElementById('workspace-result');
  function recommend() {
    const selected = Array.from(form.querySelectorAll('input:checked'));
    result.textContent = !selected.length ? 'Select your requirements to receive a recommendation.' :
      selected.some(input => input.value === 'cloud') ?
      'Recommended: Cloud Workspace. Your requirements benefit from shared records, mobile access or advanced dealership management. You can still use supported local-folder workflows.' :
      'Recommended: Local Workspace. Automate your existing desktop document workflow without additional cloud record credits.';
  }
  form.addEventListener('change', recommend);
  form.addEventListener('reset', () => { result.textContent = 'Select your requirements to receive a recommendation.'; });
  recommend();
})();
