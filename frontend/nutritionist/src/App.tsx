import React from 'react';
import { BrowserRouter } from 'react-router-dom';
import { NutritionistRoutes } from './routes/NutritionistRoutes';

const App: React.FC = () => (
  <BrowserRouter>
    <NutritionistRoutes />
  </BrowserRouter>
);

export default App;
