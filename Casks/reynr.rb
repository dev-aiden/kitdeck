cask "reynr" do
  arch arm: "aarch64", intel: "x64"

  version "0.9.2"
  sha256 arm:   "d045f6473cb647a37977fcb07c4f9b2d1bfdf34be5ae60d822e9c9811e06a525",
         intel: "649fc9864dd21a287e4b366a95680df112076af77eb36a3f27bd104d01490297"

  url "https://github.com/reynrhq/reynr/releases/download/v#{version}/Reynr_#{version}_#{arch}.dmg"
  name "Reynr"
  desc "Lightweight local workspace for running AI coding CLIs side by side without an IDE"
  homepage "https://github.com/reynrhq/reynr"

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
