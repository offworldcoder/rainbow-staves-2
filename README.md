We are creating a single web page to make this application easy to use from the internet and will require no installation.

Using a 'load sheet music' button on the screen we will load the specificed image (in pdf, jpg, png format). the image will be of sheet music. The sheet music is made up of staves. These are horizontal lines. Ther are five staves to indicate the treble notes and five horizontal lines to indicate the bass notes.

All of the sheet music is black on a white background. We need to make the horizontal stave lines coloured based on the list below. This will help people with dyslexia read the sheet music

   const colours = [
      // Treble stave line colours
      [245, 80, 87, 255],
      [237, 177, 231, 255],
      [67, 74, 220, 255],
      [165, 216, 180, 255],
      [223, 230, 100, 255],
      // Bass stave line colours
      [252, 172, 60, 255],
      [245, 80, 87, 255],
      [213, 95, 204, 255],
      [67, 74, 220, 255],
      [165, 216, 180, 255],
    ];

## Run locally

No build step. From this folder:

```bash
python3 -m http.server 8765
```

Open [http://localhost:8765](http://localhost:8765), click **Load sheet music**, choose a PDF/JPG/PNG, then **Download image** if you want to save the result.

Works best with black notation on a white background and standard grand-staff layout (five treble lines, then five bass lines per system).
