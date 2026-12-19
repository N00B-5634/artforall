sed -i '1i import React, { useState, useRef, useEffect } from "react";' src/components/Navbar.tsx
sed -i 's/import { Heart/import { Heart, ChevronDown, Plus, Check /' src/components/Navbar.tsx
