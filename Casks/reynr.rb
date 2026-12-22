cask "reynr" do
  arch arm: "aarch64", intel: "x64"

  version "0.7.4"
  sha256 arm:   "c39e496a4ee7dadefc282f42060eb330916b9e026b9a1b9aba882947dc63a665",
         intel: "b29d14209c48fd34ffef5466ffc796afb7c006e96cd51ab56cb9680f79ecc89d"

  url "https://github.com/dev-aiden/reynr/releases/download/v#{version}/Reynr_#{version}_#{arch}.dmg"
  name "Reynr"
  desc "Lightweight local workspace for running AI coding CLIs side by side without an IDE"
  homepage "https://github.com/dev-aiden/reynr"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "Reynr.app"

  zap trash: [
    "~/.reynr",
    "~/Library/Application Support/dev.aiden.reynr",
    "~/Library/Caches/dev.aiden.reynr",
    "~/Library/Preferences/dev.aiden.reynr.plist",
  ]
end
