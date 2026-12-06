import React from 'react';
import { BrowserRouter } from 'react-router-dom';
import { FitnessRouter } from './app/router';

const App: React.FC = () => (
  <BrowserRouter>
    <FitnessRouter />
  </BrowserRouter>
);

export default App;
