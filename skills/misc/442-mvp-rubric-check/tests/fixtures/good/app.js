document.getElementById('log-form').addEventListener('submit', function (event) {
  event.preventDefault();
  const name = document.getElementById('name').value.trim() || 'New plant';
  const saved = JSON.parse(localStorage.getItem('plants') || '[]');
  saved.push({ name: name, at: Date.now() });
  localStorage.setItem('plants', JSON.stringify(saved));
  document.getElementById('status').textContent = 'Saved ' + name + '. ' + saved.length + ' plant(s) stored.';
});

document.querySelectorAll('.lang button').forEach(function (button) {
  button.addEventListener('click', function () {
    document.documentElement.lang = button.getAttribute('lang');
    document.querySelector('h1').textContent = button.getAttribute('lang') === 'es' ? 'Tus plantas esta semana' : 'Your plants this week';
  });
});
