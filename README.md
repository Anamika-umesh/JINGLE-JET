# Jingle Jet

## Run the game with hand tracking

Start the backend in one terminal:

```powershell
cd backend
.\venv\Scripts\Activate.ps1
python app.py
```

Start the frontend in a second terminal:

```powershell
cd frontend
npm run dev
```

Open the Vite URL shown in the frontend terminal. On the welcome screen, select
**ENABLE HAND CONTROL** before **PLAY NOW** and follow the on-screen steering
instruction. You can also enable it after starting. Keep the backend terminal
running while playing. The backend uses the computer's camera and the model in
`backend/models`. Keyboard controls remain available while hand tracking is
enabled.

If the camera cannot open, close other apps using it and check Windows
**Settings > Privacy & security > Camera** to allow desktop apps to access it.

To install the backend dependencies in a new Python environment, run
`pip install -r requirements.txt` from the `backend` directory.
