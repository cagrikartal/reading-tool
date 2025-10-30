#!/usr/bin/env python3
"""
Generate icons for Chrome extension

Technical Logic: Uses PIL/Pillow to create simple gradient icons with text
Creates 16x16, 48x48, and 128x128 PNG files
"""

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:
    print("PIL not found. Installing Pillow...")
    import subprocess
    subprocess.check_call(['pip3', 'install', 'Pillow'])
    from PIL import Image, ImageDraw, ImageFont

def create_icon(size, filename):
    """
    Create a single icon

    Args:
        size (int): Icon size in pixels
        filename (str): Output filename
    """
    # Create image with gradient background
    img = Image.new('RGB', (size, size), color='#667eea')
    draw = ImageDraw.Draw(img)

    # Draw gradient (simple two-color)
    for y in range(size):
        # Interpolate between two colors
        ratio = y / size
        r = int(102 + (118 - 102) * ratio)
        g = int(126 + (75 - 126) * ratio)
        b = int(234 + (162 - 234) * ratio)
        draw.line([(0, y), (size, y)], fill=(r, g, b))

    # Draw text (graduation cap emoji or letter)
    text = "🎓"
    try:
        # Try to use system font
        font_size = int(size * 0.6)
        font = ImageFont.truetype("/System/Library/Fonts/Apple Color Emoji.ttc", font_size)
    except:
        # Fallback to default font with text
        text = "S"
        try:
            font = ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", int(size * 0.6))
        except:
            font = ImageFont.load_default()

    # Get text bounding box
    bbox = draw.textbbox((0, 0), text, font=font)
    text_width = bbox[2] - bbox[0]
    text_height = bbox[3] - bbox[1]

    # Center the text
    x = (size - text_width) // 2
    y = (size - text_height) // 2 - bbox[1]

    draw.text((x, y), text, fill='white', font=font)

    # Save
    img.save(filename)
    print(f"✓ Created {filename}")

# Generate icons
import os
icon_dir = '/Users/cagri/speechify-study-assistant/icons'
os.makedirs(icon_dir, exist_ok=True)

create_icon(16, f'{icon_dir}/icon16.png')
create_icon(48, f'{icon_dir}/icon48.png')
create_icon(128, f'{icon_dir}/icon128.png')

print("\n🎉 All icons generated successfully!")
